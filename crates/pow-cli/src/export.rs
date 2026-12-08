// verification for materialised `pow-export-bundle.v1` and `.v2` directories
// (docs/development/frozen-exports-brief-2026-09-12.md, section 7). the
// manifest hash and the evidence-version envelopes reuse the canonical
// module's existing helpers rather than forking them. review-snapshot
// content hashing uses an older, pre-rfc-8785 canonical form
// (`canonicalJson` in convex/lib/canonicalJson.ts) that this crate has never
// implemented, so a snapshot's content is not recomputed here: only its
// presence and cross-references are checked, and that limit is reported as
// an informational note rather than an error.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;

use anyhow::{Context, Result};
use serde::Serialize;
use serde_json::{Map, Value};

use crate::canonical;
use crate::{ExportAction, ExportArgs, ReportFormat, sha256_hex, terminal_safe};

const BUNDLE_CONTRACT: &str = "pow-export-bundle.v1";
// definition 0.1.7: v2 adds the place-level files and the counting unit
// (docs/development/frozen-exports.md, "Counting unit")
const BUNDLE_CONTRACT_V2: &str = "pow-export-bundle.v2";
// released place changes (the change record, docs/development/change-record.md):
// an optional member of either contract. when present, the manifest names
// its serials in included_place_change_serials, and every row is a released
// change whose acceptance and release are recorded, with no failed check and
// outside lane 3, except a lane-3 change released alone at a generalised
// location whose precision it states
const PLACE_CHANGES_FILE: &str = "place_changes.jsonl";
// open cases (docs/development/open-cases.md, section 6): an optional member
// of a full export only. the manifest's open_case_scope says which export it
// is; an analysis export (the default) carries no open case, and every row of
// a full one is marked open_case and passes the mirrored open-case screen
const OPEN_CASES_FILE: &str = "open_cases.jsonl";
const V2_PLACE_FILES: [&str; 4] = [
    "community_use_links.jsonl",
    "place_links.jsonl",
    "place_registry.jsonl",
    "place_year_states.jsonl",
];
// the content files every bundle of either contract holds, beside
// export_manifest.json (convex/exports.ts, requiredBundleMembers); a v2
// bundle also holds the place files
const V1_CONTENT_FILES: [&str; 15] = [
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
];

/// The bundle contract a manifest declares and verification checked it
/// against.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum BundleContract {
    V1,
    V2,
}

impl BundleContract {
    fn label(self) -> &'static str {
        match self {
            BundleContract::V1 => BUNDLE_CONTRACT,
            BundleContract::V2 => BUNDLE_CONTRACT_V2,
        }
    }

    /// the content files the contract requires, each exactly once
    fn members(self) -> BTreeSet<&'static str> {
        let mut members: BTreeSet<&'static str> = V1_CONTENT_FILES.into_iter().collect();
        if self == BundleContract::V2 {
            members.extend(V2_PLACE_FILES);
        }
        members
    }
}

/// One failed check, named by which check group it belongs to and, when the
/// failure is about a particular file, which file.
#[derive(Debug, Serialize)]
struct CheckError {
    check: &'static str,
    file: Option<String>,
    message: String,
}

#[derive(Debug, Serialize)]
struct ExportVerifyReport {
    valid: bool,
    directory: String,
    export_batch_id: Option<String>,
    manifest_hash: Option<String>,
    errors: Vec<CheckError>,
    notes: Vec<String>,
    /// the contract the manifest declares, when it is one this reader knows
    #[serde(skip)]
    contract: Option<BundleContract>,
}

/// `pow export` dispatch. Returns true when the bundle failed verification,
/// matching the exit convention `pow object verify` already uses.
pub fn run_export(args: ExportArgs) -> Result<bool> {
    match args.action {
        ExportAction::Verify(args) => {
            let report = verify_bundle(&args.dir)?;
            match args.report {
                ReportFormat::Text => print_verify_text(&report),
                ReportFormat::Json => println!("{}", serde_json::to_string(&report)?),
            }
            Ok(!report.valid)
        }
    }
}

fn push_error(
    errors: &mut Vec<CheckError>,
    check: &'static str,
    file: Option<&str>,
    message: impl Into<String>,
) {
    errors.push(CheckError {
        check,
        file: file.map(str::to_owned),
        message: message.into(),
    });
}

/// Whether a file being validated or staged is a member of a frozen bundle.
pub(crate) enum BundleMembership {
    /// no export_manifest.json sits beside the file
    NotInBundle,
    /// the bundle beside the file verifies and its manifest lists the file
    /// under its own name, so the file's bytes are the frozen bytes; the
    /// contract it verified under decides which rules its rows carry
    Verified(BundleContract),
    /// a manifest sits beside the file, but the bundle does not verify or
    /// does not list the file; the reason is given
    Unverified(String),
}

/// A file is read as frozen export output only when the bundle beside it
/// verifies in full and lists it: a site_id column or a file name alone is
/// not evidence of where a file came from.
pub(crate) fn bundle_membership(input: &Path) -> BundleMembership {
    let dir = match input.parent() {
        Some(parent) if !parent.as_os_str().is_empty() => parent,
        _ => Path::new("."),
    };
    if !dir.join("export_manifest.json").is_file() {
        return BundleMembership::NotInBundle;
    }
    let Some(name) = input.file_name().and_then(|name| name.to_str()) else {
        return BundleMembership::Unverified("the file has no readable name".to_owned());
    };
    let listed = fs::read(dir.join("export_manifest.json"))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .and_then(|manifest| {
            manifest
                .get("files")
                .and_then(Value::as_array)
                .map(|files| {
                    files
                        .iter()
                        .any(|entry| entry.get("filename").and_then(Value::as_str) == Some(name))
                })
        })
        .unwrap_or(false);
    if !listed {
        return BundleMembership::Unverified(format!(
            "the export_manifest.json beside it does not list {name}"
        ));
    }
    match verify_bundle(dir) {
        Ok(report) if report.valid => match report.contract {
            Some(contract) => BundleMembership::Verified(contract),
            None => {
                BundleMembership::Unverified("the bundle declares no known contract".to_owned())
            }
        },
        Ok(report) => BundleMembership::Unverified(
            report
                .errors
                .iter()
                .map(|error| error.message.as_str())
                .take(3)
                .collect::<Vec<_>>()
                .join("; "),
        ),
        Err(error) => BundleMembership::Unverified(format!("{error:#}")),
    }
}

/// One `files[]` entry from the manifest, with the fields verification needs.
struct FileEntry {
    filename: String,
    sha256: Option<String>,
    byte_length: Option<i64>,
    record_count: Option<i64>,
}

fn verify_bundle(dir: &Path) -> Result<ExportVerifyReport> {
    let mut errors = Vec::new();
    let mut notes = Vec::new();
    let directory = dir.display().to_string();

    let manifest_path = dir.join("export_manifest.json");
    let manifest_bytes =
        fs::read(&manifest_path).with_context(|| format!("reading {}", manifest_path.display()))?;
    let manifest_value: Value = serde_json::from_slice(&manifest_bytes)
        .with_context(|| format!("parsing {}", manifest_path.display()))?;
    let Some(manifest_object) = manifest_value.as_object() else {
        push_error(
            &mut errors,
            "manifest",
            Some("export_manifest.json"),
            "export_manifest.json must contain a JSON object",
        );
        return Ok(ExportVerifyReport {
            valid: false,
            directory,
            export_batch_id: None,
            manifest_hash: None,
            errors,
            notes,
            contract: None,
        });
    };

    let export_batch_id = manifest_object
        .get("export_batch_id")
        .and_then(Value::as_str)
        .map(str::to_owned);

    // check 1: contract labels, frozen/hash presence, manifest_hash.
    let contract = match manifest_object
        .get("bundle_contract")
        .and_then(Value::as_str)
    {
        Some(BUNDLE_CONTRACT) => Some(BundleContract::V1),
        Some(BUNDLE_CONTRACT_V2) => Some(BundleContract::V2),
        other => {
            push_error(
                &mut errors,
                "manifest",
                Some("export_manifest.json"),
                format!(
                    "bundle_contract must be {BUNDLE_CONTRACT:?} or {BUNDLE_CONTRACT_V2:?}, found {other:?}"
                ),
            );
            None
        }
    };
    let is_v2 = contract == Some(BundleContract::V2);
    match manifest_object.get("hash_contract").and_then(Value::as_str) {
        Some(hash_contract) if hash_contract == canonical::HASH_CONTRACT => {}
        other => push_error(
            &mut errors,
            "manifest",
            Some("export_manifest.json"),
            format!(
                "hash_contract must be {:?}, found {other:?}",
                canonical::HASH_CONTRACT
            ),
        ),
    }

    let frozen_at_present = manifest_object
        .get("frozen_at")
        .is_some_and(|v| !v.is_null());
    let manifest_hash_declared = manifest_object.get("manifest_hash").and_then(Value::as_str);
    if !frozen_at_present || manifest_hash_declared.is_none() {
        push_error(
            &mut errors,
            "manifest",
            Some("export_manifest.json"),
            "manifest carries no frozen_at or manifest_hash; this is a draft preview, \
             not a frozen bundle, and is refused",
        );
        return Ok(ExportVerifyReport {
            valid: false,
            directory,
            export_batch_id,
            manifest_hash: None,
            errors,
            notes,
            contract,
        });
    }
    let declared_manifest_hash = manifest_hash_declared.expect("checked above").to_owned();

    let mut without_hash = manifest_object.clone();
    without_hash.remove("manifest_hash");
    match canonical::object_hash(&Value::Object(without_hash)) {
        Ok(recomputed) if recomputed == declared_manifest_hash => {}
        Ok(recomputed) => push_error(
            &mut errors,
            "manifest",
            Some("export_manifest.json"),
            format!(
                "manifest_hash {declared_manifest_hash:?} does not match the recomputed hash {recomputed:?}"
            ),
        ),
        Err(error) => push_error(
            &mut errors,
            "manifest",
            Some("export_manifest.json"),
            format!("manifest_hash could not be recomputed: {error}"),
        ),
    }

    // check 2 (part one): the files[] array is well formed, sorted, and
    // never lists export_manifest.json itself.
    let mut file_entries = Vec::new();
    match manifest_object.get("files") {
        Some(Value::Array(items)) => {
            for (index, item) in items.iter().enumerate() {
                let Some(object) = item.as_object() else {
                    push_error(
                        &mut errors,
                        "files",
                        None,
                        format!("files[{index}] must be an object"),
                    );
                    continue;
                };
                let Some(filename) = object.get("filename").and_then(Value::as_str) else {
                    push_error(
                        &mut errors,
                        "files",
                        None,
                        format!("files[{index}] is missing filename"),
                    );
                    continue;
                };
                file_entries.push(FileEntry {
                    filename: filename.to_owned(),
                    sha256: object
                        .get("sha256")
                        .and_then(Value::as_str)
                        .map(str::to_owned),
                    byte_length: object.get("byte_length").and_then(Value::as_i64),
                    record_count: object.get("record_count").and_then(Value::as_i64),
                });
            }
        }
        _ => push_error(
            &mut errors,
            "files",
            None,
            "manifest `files` must be an array",
        ),
    }

    for entry in &file_entries {
        if entry.filename == "export_manifest.json" {
            push_error(
                &mut errors,
                "files",
                Some(entry.filename.as_str()),
                "files must not list export_manifest.json",
            );
        }
    }
    for window in file_entries.windows(2) {
        match window[0].filename.cmp(&window[1].filename) {
            std::cmp::Ordering::Less => {}
            std::cmp::Ordering::Equal => push_error(
                &mut errors,
                "files",
                Some(window[0].filename.as_str()),
                format!(
                    "files contains the duplicate filename {:?}",
                    window[0].filename
                ),
            ),
            std::cmp::Ordering::Greater => push_error(
                &mut errors,
                "files",
                None,
                format!(
                    "files is not sorted by filename: {:?} precedes {:?}",
                    window[0].filename, window[1].filename
                ),
            ),
        }
    }

    // check 2 (part two): every regular file in the directory is either
    // export_manifest.json, SHA256SUMS, or a listed file; every listed file
    // exists on disk with the declared byte length and sha256.
    let listed: BTreeSet<String> = file_entries
        .iter()
        .map(|entry| entry.filename.clone())
        .collect();
    // the manifest lists exactly the members its contract requires, as
    // Convex retrieval demands (convex/exports.ts, assertContractMembers):
    // a manifest and a directory that agree in leaving a member out, or in
    // carrying one the contract does not name, are refused
    if let Some(contract) = contract {
        let required = contract.members();
        for name in &required {
            if !listed.contains(*name) {
                push_error(
                    &mut errors,
                    "files",
                    Some(name),
                    format!("a {} manifest must list this file", contract.label()),
                );
            }
        }
        for name in &listed {
            if name != "export_manifest.json"
                && name != PLACE_CHANGES_FILE
                && name != OPEN_CASES_FILE
                && !required.contains(name.as_str())
            {
                push_error(
                    &mut errors,
                    "files",
                    Some(name),
                    format!("{} has no such member", contract.label()),
                );
            }
        }
    }
    let mut on_disk_entries =
        fs::read_dir(dir).with_context(|| format!("reading directory {}", dir.display()))?;
    while let Some(entry) = on_disk_entries.next().transpose()? {
        if !entry.file_type()?.is_file() {
            continue;
        }
        let filename = entry.file_name().to_string_lossy().into_owned();
        if filename == "export_manifest.json"
            || filename == "SHA256SUMS"
            || listed.contains(&filename)
        {
            continue;
        }
        push_error(
            &mut errors,
            "files",
            Some(&filename),
            "file is present in the directory but is not listed in the manifest's files[]",
        );
    }

    let mut file_bytes: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    for entry in &file_entries {
        let path = dir.join(&entry.filename);
        let bytes = match fs::read(&path) {
            Ok(bytes) => bytes,
            Err(_) => {
                push_error(
                    &mut errors,
                    "files",
                    Some(entry.filename.as_str()),
                    "listed file is missing from the directory",
                );
                continue;
            }
        };

        let actual_sha256 = sha256_hex(&bytes);
        if entry.sha256.as_deref() != Some(actual_sha256.as_str()) {
            push_error(
                &mut errors,
                "files",
                Some(entry.filename.as_str()),
                format!(
                    "sha256 mismatch: manifest says {:?}, the file's bytes hash to {actual_sha256:?}",
                    entry.sha256
                ),
            );
        }
        let actual_len = bytes.len() as i64;
        if entry.byte_length != Some(actual_len) {
            push_error(
                &mut errors,
                "files",
                Some(entry.filename.as_str()),
                format!(
                    "byte_length mismatch: manifest says {:?}, the file is {actual_len} bytes",
                    entry.byte_length
                ),
            );
        }

        // check 3: record_count matches the JSONL line count or the CSV
        // data-row count (quoted newlines respected).
        match count_records(&entry.filename, &bytes) {
            Ok(Some(actual_records)) => {
                let actual_records = actual_records as i64;
                if entry.record_count != Some(actual_records) {
                    push_error(
                        &mut errors,
                        "record_count",
                        Some(entry.filename.as_str()),
                        format!(
                            "record_count mismatch: manifest says {:?}, the file holds {actual_records}",
                            entry.record_count
                        ),
                    );
                }
            }
            Ok(None) => {}
            Err(error) => push_error(
                &mut errors,
                "record_count",
                Some(entry.filename.as_str()),
                format!("could not count records: {error}"),
            ),
        }

        file_bytes.insert(entry.filename.clone(), bytes);
    }

    // checks 4 to 6 read the row content of the bundle's JSONL files.
    let tasks_rows = read_jsonl_objects("tasks.jsonl", file_bytes.get("tasks.jsonl"), &mut errors);
    let decision_rows = read_jsonl_objects(
        "review_decisions.jsonl",
        file_bytes.get("review_decisions.jsonl"),
        &mut errors,
    );
    let acceptance_rows = read_jsonl_objects(
        "task_acceptances.jsonl",
        file_bytes.get("task_acceptances.jsonl"),
        &mut errors,
    );
    let draft_rows = read_jsonl_objects(
        "evidence_drafts.jsonl",
        file_bytes.get("evidence_drafts.jsonl"),
        &mut errors,
    );
    let snapshot_rows = read_jsonl_objects(
        "review_snapshots.jsonl",
        file_bytes.get("review_snapshots.jsonl"),
        &mut errors,
    );

    // check 4: membership.
    let task_ids: BTreeSet<String> = string_field_set(&tasks_rows, "task_id");
    let included_task_ids = manifest_string_array(manifest_object, "included_task_ids");
    if task_ids != included_task_ids {
        push_error(
            &mut errors,
            "membership",
            Some("tasks.jsonl"),
            "the set of task_id in tasks.jsonl does not equal included_task_ids",
        );
    }

    let decision_ids: BTreeSet<String> = string_field_set(&decision_rows, "review_decision_id");
    let included_decision_ids =
        manifest_string_array(manifest_object, "included_review_decision_ids");
    if decision_ids != included_decision_ids {
        push_error(
            &mut errors,
            "membership",
            Some("review_decisions.jsonl"),
            "the set of review_decision_id in review_decisions.jsonl does not equal \
             included_review_decision_ids",
        );
    }

    let acceptance_ids: BTreeSet<String> = string_field_set(&acceptance_rows, "acceptance_id");
    let included_acceptance_ids = manifest_string_array(manifest_object, "included_acceptance_ids");
    if !included_acceptance_ids.is_subset(&acceptance_ids) {
        push_error(
            &mut errors,
            "membership",
            Some("task_acceptances.jsonl"),
            "included_acceptance_ids is not a subset of the acceptance_id set in \
             task_acceptances.jsonl",
        );
    }

    for row in &draft_rows {
        if let Some(task_id) = row.get("task_id").and_then(Value::as_str)
            && !task_ids.contains(task_id)
        {
            push_error(
                &mut errors,
                "membership",
                Some("evidence_drafts.jsonl"),
                format!("a draft names task_id {task_id:?}, which is not an included task"),
            );
        }
    }

    let draft_ids: BTreeSet<String> = string_field_set(&draft_rows, "evidence_draft_id");
    for row in &decision_rows {
        if let Some(draft_id) = row.get("evidence_draft_id").and_then(Value::as_str)
            && !draft_ids.contains(draft_id)
        {
            push_error(
                &mut errors,
                "membership",
                Some("review_decisions.jsonl"),
                format!(
                    "a decision names evidence_draft_id {draft_id:?}, which is not a draft \
                     in the bundle"
                ),
            );
        }
    }

    // check 5: pins. each evidence_versions.jsonl row is the stored Convex
    // document, not a bare envelope: it wraps the evidence-version.v1
    // envelope as a JSON string in `envelope_json`. verify the inner
    // envelope, then require the row's own `object_hash` to agree with it, so
    // a row cannot claim a pin its wrapped envelope does not actually carry.
    // collect the object_hash and snapshot_hash sets before walking decisions.
    let mut version_object_hashes: BTreeSet<String> = BTreeSet::new();
    if let Some(bytes) = file_bytes.get("evidence_versions.jsonl") {
        for (index, line) in split_nonempty_lines(bytes) {
            let row = match serde_json::from_str::<Value>(line) {
                Ok(Value::Object(row)) => row,
                Ok(_) => {
                    push_error(
                        &mut errors,
                        "pins",
                        Some("evidence_versions.jsonl"),
                        format!("line {index} is not a JSON object"),
                    );
                    continue;
                }
                Err(error) => {
                    push_error(
                        &mut errors,
                        "pins",
                        Some("evidence_versions.jsonl"),
                        format!("line {index} is not valid JSON: {error}"),
                    );
                    continue;
                }
            };
            let row_object_hash = row.get("object_hash").and_then(Value::as_str);
            let Some(envelope_json) = row.get("envelope_json").and_then(Value::as_str) else {
                push_error(
                    &mut errors,
                    "pins",
                    Some("evidence_versions.jsonl"),
                    format!("line {index} is missing a string envelope_json"),
                );
                continue;
            };
            let envelope: Value = match serde_json::from_str(envelope_json) {
                Ok(value) => value,
                Err(error) => {
                    push_error(
                        &mut errors,
                        "pins",
                        Some("evidence_versions.jsonl"),
                        format!("line {index} envelope_json is not valid JSON: {error}"),
                    );
                    continue;
                }
            };
            match canonical::verify_envelope(&envelope) {
                Ok(verified) => {
                    if row_object_hash != Some(verified.object_hash.as_str()) {
                        push_error(
                            &mut errors,
                            "pins",
                            Some("evidence_versions.jsonl"),
                            format!(
                                "line {index} object_hash {row_object_hash:?} does not match its \
                                 envelope_json's object_hash {:?}",
                                verified.object_hash
                            ),
                        );
                    }
                    version_object_hashes.insert(verified.object_hash);
                }
                Err(envelope_errors) => push_error(
                    &mut errors,
                    "pins",
                    Some("evidence_versions.jsonl"),
                    format!(
                        "line {index} envelope_json failed verification: {}",
                        envelope_errors.join("; ")
                    ),
                ),
            }
        }
    }
    let manifest_version_hashes = manifest_string_array(manifest_object, "evidence_version_hashes");
    if version_object_hashes != manifest_version_hashes {
        push_error(
            &mut errors,
            "pins",
            Some("evidence_versions.jsonl"),
            "the set of envelope object_hash values does not equal evidence_version_hashes",
        );
    }

    let snapshot_hashes: BTreeSet<String> = string_field_set(&snapshot_rows, "snapshot_hash");
    let manifest_snapshot_hashes = manifest_string_array(manifest_object, "review_snapshot_hashes");
    if snapshot_hashes != manifest_snapshot_hashes {
        push_error(
            &mut errors,
            "pins",
            Some("review_snapshots.jsonl"),
            "the set of snapshot_hash values does not equal review_snapshot_hashes",
        );
    }
    notes.push(
        "review_snapshots.jsonl: the snapshot content hash is sha256 over the older, \
         pre-RFC-8785 canonicalJson form; this crate has no implementation of that form, \
         so snapshot content is not recomputed here (presence and cross-references only)"
            .to_owned(),
    );

    let draft_by_id: BTreeMap<&str, &Map<String, Value>> = draft_rows
        .iter()
        .filter_map(|row| {
            row.get("evidence_draft_id")
                .and_then(Value::as_str)
                .map(|id| (id, row))
        })
        .collect();
    let decision_by_id: BTreeMap<&str, &Map<String, Value>> = decision_rows
        .iter()
        .filter_map(|row| {
            row.get("review_decision_id")
                .and_then(Value::as_str)
                .map(|id| (id, row))
        })
        .collect();
    let task_by_id: BTreeMap<&str, &Map<String, Value>> = tasks_rows
        .iter()
        .filter_map(|row| {
            row.get("task_id")
                .and_then(Value::as_str)
                .map(|id| (id, row))
        })
        .collect();

    for row in &decision_rows {
        let review_decision_id = row
            .get("review_decision_id")
            .and_then(Value::as_str)
            .unwrap_or("<unknown review_decision_id>");
        if let Some(decision_hash) = row.get("evidence_version_hash").and_then(Value::as_str) {
            if let Some(draft_id) = row.get("evidence_draft_id").and_then(Value::as_str)
                && let Some(draft) = draft_by_id.get(draft_id)
            {
                let draft_hash = draft.get("evidence_version_hash").and_then(Value::as_str);
                if draft_hash != Some(decision_hash) {
                    push_error(
                        &mut errors,
                        "pins",
                        Some("review_decisions.jsonl"),
                        format!(
                            "decision {review_decision_id:?} pins evidence_version_hash \
                             {decision_hash:?}, which does not match draft {draft_id:?}'s \
                             evidence_version_hash {draft_hash:?}"
                        ),
                    );
                }
            }
            if !version_object_hashes.contains(decision_hash) {
                push_error(
                    &mut errors,
                    "pins",
                    Some("evidence_versions.jsonl"),
                    format!(
                        "decision {review_decision_id:?} pins evidence_version_hash \
                         {decision_hash:?}, which no envelope's object_hash matches"
                    ),
                );
            }
        }
        if let Some(snapshot_hash) = row.get("review_snapshot_hash").and_then(Value::as_str)
            && !snapshot_hashes.contains(snapshot_hash)
        {
            push_error(
                &mut errors,
                "pins",
                Some("review_snapshots.jsonl"),
                format!(
                    "decision {review_decision_id:?} names review_snapshot_hash \
                     {snapshot_hash:?}, which is not present in review_snapshots.jsonl"
                ),
            );
        }
    }

    // check 6: only the latest `accepted` acceptance per task carries export
    // authority (convex/exports.ts, createExportBatch): an earlier accepted
    // acceptance that a later PI return and a fresh review superseded is
    // retained history, not a live claim, and its draft may since have moved
    // on (superseded, withdrawn). group task_acceptances.jsonl by task_id,
    // keep only the greatest (created_at, _creationTime) accepted row per
    // task, and apply the decision/draft/task chain to that row alone.
    let mut acceptances_by_task: BTreeMap<&str, Vec<&Map<String, Value>>> = BTreeMap::new();
    // whether each task's authority draft is private (privacy_flag not
    // clear), for the v2 privacy check
    let mut task_private: BTreeMap<String, bool> = BTreeMap::new();
    // the drafts with a current period or claim that is not clear: their
    // task is private even when the draft itself is clear, as the exporter
    // reads it (convex/lib/placeExport.ts, taskIsPrivate)
    let mut uncleared_drafts: BTreeSet<String> = BTreeSet::new();
    if is_v2 {
        // parse failures in these files are reported by their own checks
        let mut ignored = Vec::new();
        for name in ["site_occupancies.jsonl", "historical_claims.jsonl"] {
            for row in read_jsonl_objects(name, file_bytes.get(name), &mut ignored) {
                let current = matches!(
                    row.get("claim_status").and_then(Value::as_str),
                    None | Some("submitted")
                );
                if current && row.get("privacy_flag").and_then(Value::as_str) != Some("clear") {
                    if let Some(parent) =
                        row.get("parent_evidence_draft_id").and_then(Value::as_str)
                    {
                        uncleared_drafts.insert(parent.to_owned());
                    }
                }
            }
        }
    }
    for row in &acceptance_rows {
        if let Some(task_id) = row.get("task_id").and_then(Value::as_str) {
            acceptances_by_task.entry(task_id).or_default().push(row);
        }
    }

    for task_id in &included_task_ids {
        // the decision carrying the task's export authority, chosen as the
        // exporter chooses it (exportAuthorityDecision in
        // convex/lib/exportEligibility.ts): the one the task's latest
        // accepted acceptance names, or, for a task accepted before the
        // acceptance layer and so carrying no acceptance row, the task's
        // newest accepted_for_export decision. a task whose acceptance rows
        // hold no accepted one (it was returned) has no authority
        let task_acceptances = acceptances_by_task
            .get(task_id.as_str())
            .map(Vec::as_slice)
            .unwrap_or_default();
        let latest = newest_row(
            task_acceptances
                .iter()
                .copied()
                .filter(|row| row.get("outcome").and_then(Value::as_str) == Some("accepted")),
            "acceptance_id",
        );
        let (review_decision_id, named_by) = match latest {
            Some(row) => {
                let acceptance_id = row
                    .get("acceptance_id")
                    .and_then(Value::as_str)
                    .unwrap_or("<unknown acceptance_id>");
                let Some(review_decision_id) =
                    row.get("review_decision_id").and_then(Value::as_str)
                else {
                    push_error(
                        &mut errors,
                        "acceptance",
                        Some("task_acceptances.jsonl"),
                        format!(
                            "accepted acceptance {acceptance_id:?} carries no review_decision_id"
                        ),
                    );
                    continue;
                };
                (
                    review_decision_id,
                    format!("accepted acceptance {acceptance_id:?}"),
                )
            }
            None if task_acceptances.is_empty() => {
                let fallback = newest_row(
                    decision_rows.iter().filter(|row| {
                        row.get("task_id").and_then(Value::as_str) == Some(task_id.as_str())
                            && row.get("decision_status").and_then(Value::as_str)
                                == Some("accepted_for_export")
                    }),
                    "review_decision_id",
                );
                let Some(review_decision_id) = fallback
                    .and_then(|row| row.get("review_decision_id"))
                    .and_then(Value::as_str)
                else {
                    push_error(
                        &mut errors,
                        "acceptance",
                        Some("task_acceptances.jsonl"),
                        format!(
                            "task {task_id:?} has no accepted acceptance and no \
                             accepted_for_export decision"
                        ),
                    );
                    continue;
                };
                (
                    review_decision_id,
                    format!(
                        "the newest accepted decision of task {task_id:?}, which has no acceptance row"
                    ),
                )
            }
            None => {
                push_error(
                    &mut errors,
                    "acceptance",
                    Some("task_acceptances.jsonl"),
                    format!("task {task_id:?} has no accepted acceptance"),
                );
                continue;
            }
        };
        let Some(decision) = decision_by_id.get(review_decision_id) else {
            push_error(
                &mut errors,
                "acceptance",
                Some("task_acceptances.jsonl"),
                format!("{named_by} names missing review_decision_id {review_decision_id:?}"),
            );
            continue;
        };
        if decision.get("decision_status").and_then(Value::as_str) != Some("accepted_for_export") {
            push_error(
                &mut errors,
                "acceptance",
                Some("review_decisions.jsonl"),
                format!(
                    "decision {review_decision_id:?}, named by {named_by}, is not \
                     accepted_for_export"
                ),
            );
            continue;
        }
        let Some(draft_id) = decision.get("evidence_draft_id").and_then(Value::as_str) else {
            push_error(
                &mut errors,
                "acceptance",
                Some("review_decisions.jsonl"),
                format!("decision {review_decision_id:?} carries no evidence_draft_id"),
            );
            continue;
        };
        let Some(draft) = draft_by_id.get(draft_id) else {
            push_error(
                &mut errors,
                "acceptance",
                Some("evidence_drafts.jsonl"),
                format!(
                    "decision {review_decision_id:?} names missing evidence_draft_id {draft_id:?}"
                ),
            );
            continue;
        };
        if let Some(draft_task) = draft.get("task_id").and_then(Value::as_str) {
            let private = draft.get("privacy_flag").and_then(Value::as_str) != Some("clear")
                || uncleared_drafts.contains(draft_id);
            task_private.insert(draft_task.to_owned(), private);
        }
        if draft.get("draft_status").and_then(Value::as_str) != Some("accepted_for_export") {
            push_error(
                &mut errors,
                "acceptance",
                Some("evidence_drafts.jsonl"),
                format!("draft {draft_id:?}'s draft_status is not accepted_for_export"),
            );
            continue;
        }
        let Some(task_id) = draft.get("task_id").and_then(Value::as_str) else {
            push_error(
                &mut errors,
                "acceptance",
                Some("evidence_drafts.jsonl"),
                format!("draft {draft_id:?} carries no task_id"),
            );
            continue;
        };
        let Some(task) = task_by_id.get(task_id) else {
            push_error(
                &mut errors,
                "acceptance",
                Some("tasks.jsonl"),
                format!("draft {draft_id:?} names missing task_id {task_id:?}"),
            );
            continue;
        };
        let status = task.get("status").and_then(Value::as_str);
        if !matches!(status, Some("exported") | Some("pi_accepted")) {
            push_error(
                &mut errors,
                "acceptance",
                Some("tasks.jsonl"),
                format!("task {task_id:?}'s status {status:?} is neither exported nor pi_accepted"),
            );
        }
    }

    if is_v2 {
        verify_place_files(&file_bytes, &task_private, &mut errors);
    }
    verify_place_changes(manifest_object, &listed, &file_bytes, &mut errors);
    verify_open_cases(manifest_object, &listed, &file_bytes, &mut errors);

    let valid = errors.is_empty();
    Ok(ExportVerifyReport {
        valid,
        directory,
        export_batch_id,
        manifest_hash: Some(declared_manifest_hash),
        errors,
        notes,
        contract,
    })
}

/// check 7 (pow-export-bundle.v2): the counting unit and privacy. counts are
/// recovered from place identifiers, so place_registry.jsonl has one row
/// per site_id, place_year_states.jsonl has exactly one row for each active
/// site_id and each target year and none for a retired or unknown one, and
/// site_evidence_wide.csv holds exactly one row for each active site_id and
/// no row without a site_id. no row of a task whose evidence is private (its
/// authority draft, or a current period or claim on it, is not clear)
/// enters a place file, and no place file names such a task.
fn verify_place_files(
    file_bytes: &BTreeMap<String, Vec<u8>>,
    task_private: &BTreeMap<String, bool>,
    errors: &mut Vec<CheckError>,
) {
    let registry = read_jsonl_objects(
        "place_registry.jsonl",
        file_bytes.get("place_registry.jsonl"),
        errors,
    );
    let states = read_jsonl_objects(
        "place_year_states.jsonl",
        file_bytes.get("place_year_states.jsonl"),
        errors,
    );
    let use_links = read_jsonl_objects(
        "community_use_links.jsonl",
        file_bytes.get("community_use_links.jsonl"),
        errors,
    );
    let place_links = read_jsonl_objects(
        "place_links.jsonl",
        file_bytes.get("place_links.jsonl"),
        errors,
    );

    let mut registered = BTreeSet::new();
    let mut active = BTreeSet::new();
    for row in &registry {
        let Some(site_id) = row.get("site_id").and_then(Value::as_str) else {
            push_error(
                errors,
                "counting",
                Some("place_registry.jsonl"),
                "a row carries no site_id",
            );
            continue;
        };
        if !registered.insert(site_id.to_owned()) {
            push_error(
                errors,
                "counting",
                Some("place_registry.jsonl"),
                format!("site_id {site_id:?} has more than one row"),
            );
        }
        if row.get("status").and_then(Value::as_str) == Some("active") {
            active.insert(site_id.to_owned());
        }
    }

    // the bundle's target years come from the wide csv header alone, so a
    // year missing for every place, and an extra year added for every place,
    // are both caught; a country with no configured waves has none
    let header_years: Option<BTreeSet<i64>> = file_bytes
        .get("site_evidence_wide.csv")
        .filter(|bytes| !bytes.is_empty())
        .and_then(|bytes| {
            let mut reader = csv::ReaderBuilder::new()
                .flexible(true)
                .from_reader(bytes.as_slice());
            reader.headers().ok().map(|headers| {
                headers
                    .iter()
                    .filter_map(|name| {
                        name.strip_prefix("target_year_")
                            .and_then(|rest| rest.strip_suffix("_status"))
                            .and_then(|digits| digits.parse::<i64>().ok())
                    })
                    .collect()
            })
        });
    let mut years = BTreeSet::new();
    let mut cells = BTreeSet::new();
    // each (site_id, year) row's status, for the comparison with the wide csv
    let mut cell_status: BTreeMap<(String, i64), String> = BTreeMap::new();
    for row in &states {
        let site_id = row.get("site_id").and_then(Value::as_str);
        let year = row.get("target_year").and_then(Value::as_i64);
        let (Some(site_id), Some(year)) = (site_id, year) else {
            push_error(
                errors,
                "counting",
                Some("place_year_states.jsonl"),
                "a row lacks a site_id or a target_year",
            );
            continue;
        };
        years.insert(year);
        if header_years
            .as_ref()
            .is_some_and(|expected| !expected.contains(&year))
        {
            push_error(
                errors,
                "counting",
                Some("place_year_states.jsonl"),
                format!(
                    "site_id {site_id:?} has a row for {year}, which is not a target year of the bundle"
                ),
            );
        }
        if !cells.insert((site_id.to_owned(), year)) {
            push_error(
                errors,
                "counting",
                Some("place_year_states.jsonl"),
                format!("site_id {site_id:?} has more than one row for {year}"),
            );
        } else if let Some(status) = row.get("status").and_then(Value::as_str) {
            cell_status.insert((site_id.to_owned(), year), status.to_owned());
        }
        if !active.contains(site_id) {
            push_error(
                errors,
                "counting",
                Some("place_year_states.jsonl"),
                format!("site_id {site_id:?} is not an active place in place_registry.jsonl"),
            );
        }
    }
    // every active place has a wide row, so a bundle with active places and
    // an empty wide csv is refused here rather than skipped
    let expected_years = match &header_years {
        Some(header) => header.clone(),
        None => {
            if !active.is_empty() {
                push_error(
                    errors,
                    "counting",
                    Some("site_evidence_wide.csv"),
                    "place_registry.jsonl lists active places but site_evidence_wide.csv has no rows",
                );
            }
            years.clone()
        }
    };
    for site_id in &active {
        for year in &expected_years {
            if !cells.contains(&(site_id.clone(), *year)) {
                push_error(
                    errors,
                    "counting",
                    Some("place_year_states.jsonl"),
                    format!("site_id {site_id:?} has no row for {year}"),
                );
            }
        }
    }

    if let Some(bytes) = file_bytes.get("site_evidence_wide.csv")
        && !bytes.is_empty()
    {
        let mut reader = csv::ReaderBuilder::new()
            .flexible(true)
            .from_reader(bytes.as_slice());
        let column = reader
            .headers()
            .ok()
            .and_then(|headers| headers.iter().position(|name| name == "site_id"));
        match column {
            None => push_error(
                errors,
                "counting",
                Some("site_evidence_wide.csv"),
                "a pow-export-bundle.v2 wide csv must carry a site_id column",
            ),
            Some(column) => {
                let privacy_column = reader
                    .headers()
                    .ok()
                    .and_then(|headers| headers.iter().position(|name| name == "privacy_flag"));
                // each target year's status column, by position
                let status_columns: Vec<(i64, usize)> = reader
                    .headers()
                    .map(|headers| {
                        headers
                            .iter()
                            .enumerate()
                            .filter_map(|(index, name)| {
                                name.strip_prefix("target_year_")
                                    .and_then(|rest| rest.strip_suffix("_status"))
                                    .and_then(|digits| digits.parse::<i64>().ok())
                                    .map(|year| (year, index))
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                let mut seen = BTreeSet::new();
                for record in reader.records().flatten() {
                    let site_id = record.get(column).unwrap_or_default();
                    if site_id.is_empty() {
                        push_error(
                            errors,
                            "counting",
                            Some("site_evidence_wide.csv"),
                            "a row carries no site_id",
                        );
                        continue;
                    }
                    if !seen.insert(site_id.to_owned()) {
                        push_error(
                            errors,
                            "counting",
                            Some("site_evidence_wide.csv"),
                            format!("site_id {site_id:?} has more than one row"),
                        );
                    }
                    // a clear row stands for an active place of the registry;
                    // a row that is not clear is refused by the privacy rule
                    let clear = privacy_column
                        .and_then(|index| record.get(index))
                        .is_none_or(|flag| flag == "clear");
                    if clear && !active.contains(site_id) {
                        push_error(
                            errors,
                            "counting",
                            Some("site_evidence_wide.csv"),
                            format!(
                                "site_id {site_id:?} has a clear row but is not an active place in place_registry.jsonl"
                            ),
                        );
                    }
                    // a clear row and the annual grid state each year of the
                    // place alike, so counting either file gives one answer;
                    // a year with no grid row is reported above
                    if clear {
                        for (year, index) in &status_columns {
                            let wide_status = record.get(*index).unwrap_or_default();
                            if let Some(grid_status) = cell_status.get(&(site_id.to_owned(), *year))
                                && wide_status != grid_status
                            {
                                push_error(
                                    errors,
                                    "counting",
                                    Some("site_evidence_wide.csv"),
                                    format!(
                                        "site_id {site_id:?} reads {wide_status:?} for {year} here but {grid_status:?} in place_year_states.jsonl"
                                    ),
                                );
                            }
                        }
                    }
                }
                for site_id in &active {
                    if !seen.contains(site_id) {
                        push_error(
                            errors,
                            "counting",
                            Some("site_evidence_wide.csv"),
                            format!("active site_id {site_id:?} has no row"),
                        );
                    }
                }
            }
        }
    }

    for (filename, rows) in [
        ("place_year_states.jsonl", &states),
        ("community_use_links.jsonl", &use_links),
        ("place_links.jsonl", &place_links),
    ] {
        for row in rows {
            let Some(task_id) = row.get("task_id").and_then(Value::as_str) else {
                continue;
            };
            if task_private.get(task_id) == Some(&true) {
                push_error(
                    errors,
                    "privacy",
                    Some(filename),
                    format!(
                        "task {task_id:?}'s evidence is not cleared for publication, yet it has a row here"
                    ),
                );
            }
        }
    }
    // a registry row or a place link never names a private task: as a task
    // ref, as the minting task, or as the other end of a link
    let is_private = |task_id: &str| task_private.get(task_id) == Some(&true);
    for row in &registry {
        let site_id = row
            .get("site_id")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let mut named: Vec<&str> = row
            .get("refs")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter(|item| item.get("ref_kind").and_then(Value::as_str) == Some("task"))
            .filter_map(|item| item.get("ref").and_then(Value::as_str))
            .collect();
        if let Some(minted) = row.get("minted_from_task_id").and_then(Value::as_str) {
            named.push(minted);
        }
        for task_id in named.into_iter().filter(|task_id| is_private(task_id)) {
            push_error(
                errors,
                "privacy",
                Some("place_registry.jsonl"),
                format!(
                    "site_id {site_id:?} names task {task_id:?}, whose evidence is not cleared for publication"
                ),
            );
        }
    }
    for row in &place_links {
        if let Some(to_ref) = row.get("to_ref").and_then(Value::as_str)
            && is_private(to_ref)
        {
            push_error(
                errors,
                "privacy",
                Some("place_links.jsonl"),
                format!(
                    "a link names task {to_ref:?}, whose evidence is not cleared for publication"
                ),
            );
        }
    }
}

/// The fields a released place-change row may carry, at each level
/// (convex/lib/placeChangePublic.ts writes these and nothing else). No text a
/// person typed is published: reasons, a basis, notes, override reasons,
/// check notes, earlier values and a source's verbatim claim are refused by
/// name. A place's name (`place_label`, or a proposal entry of facet
/// `name`) is the one typed value allowed, and only outside lane 3.
const ROW_FIELDS: &[&str] = &[
    "change_serial",
    "place_key",
    "place_id",
    "place_label",
    "country_code",
    "location",
    "location_precision",
    "base_version",
    "content_hash",
    "author",
    "author_kind",
    "proposal",
    "source_claim",
    "checklist",
    "lane",
    "state",
    "review_state",
    "corrects",
    "decision",
    "release",
    "events",
    "created_at",
];
const PROPOSAL_FIELDS: &[&str] = &["facet", "value", "value_hash", "evidence"];
const SOURCE_CLAIM_FIELDS: &[&str] = &["record_ref", "release", "licence", "attribution"];
const CHECK_FIELDS: &[&str] = &["check", "result", "overridden"];
const DECISION_FIELDS: &[&str] = &["outcome", "by", "at", "decision_hash"];
const RELEASE_FIELDS: &[&str] = &[
    "by",
    "at",
    "place_version",
    "release_hash",
    "batch_id",
    "generalised",
];
const GENERALISED_FIELDS: &[&str] = &["precision", "location"];
const LOCATION_FIELDS: &[&str] = &["lat", "lon"];
const EVENT_FIELDS: &[&str] = &["kind", "by", "role", "at", "event_hash"];

/// Facets and their vocabularies (convex/lib/placeChangeChecks.ts).
const FACETS: &[&str] = &[
    "tradition",
    "denomination",
    "worship_use",
    "name",
    "period",
    "start_year",
    "end_year",
];
const TRADITIONS: &[&str] = &[
    "christian",
    "muslim",
    "hindu",
    "buddhist",
    "jewish",
    "sikh",
    "shinto",
    "taoist",
    "other",
    "unknown",
];
const WORSHIP_USE: &[&str] = &["in_use", "not_in_use", "unknown"];

/// The project's denomination taxonomy, as C6 reads it: every code,
/// OpenStreetMap alias and label, lower-cased, and "unknown".
const DENOMINATION_TAXONOMY: &str = include_str!("../../../schemas/denomination-taxonomy.json");

fn denomination_words() -> BTreeSet<String> {
    let mut words = BTreeSet::from(["unknown".to_owned()]);
    let Ok(taxonomy) = serde_json::from_str::<Value>(DENOMINATION_TAXONOMY) else {
        return words;
    };
    for d in taxonomy
        .get("denominations")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let mut add = |v: Option<&Value>| {
            if let Some(s) = v.and_then(Value::as_str) {
                words.insert(s.trim().to_lowercase());
            }
        };
        add(d.get("code"));
        for alias in d
            .get("osm_aliases")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            add(Some(alias));
        }
        for label in d
            .get("labels")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            add(label.get("label"));
        }
    }
    words
}

/// Whether a facet's value is one its vocabulary holds, or a year or period.
fn vocabulary_value(facet: &str, value: &str, denominations: &BTreeSet<String>) -> bool {
    let v = value.trim();
    let year = |s: &str| !s.is_empty() && s.len() <= 4 && s.bytes().all(|b| b.is_ascii_digit());
    match facet {
        "tradition" => TRADITIONS.contains(&v),
        "worship_use" => WORSHIP_USE.contains(&v),
        "denomination" => denominations.contains(&v.to_lowercase()),
        "start_year" | "end_year" => year(v),
        "period" => match v.split_once('/') {
            Some((a, b)) => {
                (a.is_empty() || year(a))
                    && (b.is_empty() || year(b))
                    && !(a.is_empty() && b.is_empty())
            }
            None => false,
        },
        _ => false,
    }
}

/// Percent-decoding of a link, as a browser shows it ("+" read as a space).
fn percent_decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("");
                if let Ok(byte) = u8::from_str_radix(hex, 16) {
                    out.push(byte);
                    i += 3;
                    continue;
                }
                out.push(b'%');
            }
            b'+' => out.push(b' '),
            other => out.push(other),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Whether a text holds something that reads as a personal detail: an email
/// address (written with "@", "[at]" or "at ... dot"), or a run of seven or
/// more digits written as a telephone number is (spaces, dots, hyphens or
/// brackets between them, not inside a decimal or a coordinate).
fn reads_as_personal_detail(text: &str) -> bool {
    let lower = text.to_lowercase();
    // the full-width and small commercial at read as "@"
    if lower.contains(['@', '\u{FF20}', '\u{FE6B}'])
        || lower.contains("[at]")
        || lower.contains("(at)")
        || lower.contains(" dot ")
    {
        return true;
    }
    if [
        "lives at",
        "lives in",
        "home address",
        "phone number",
        "mobile number",
    ]
    .iter()
    .any(|w| lower.contains(w))
    {
        return true;
    }
    // a telephone number: a run of 7 to 15 digits joined only by spaces,
    // dots, hyphens or brackets, starting with 0, + or a bracket (but not a
    // bracketed timestamp or a bracket that opens on a word), wherever it
    // stands in the text; the run ends at its last digit, and the character
    // after that digit is not a letter or a digit. not one: a plain decimal, a
    // bracketed year range ("(1886-1890)") and a valid ISBN after the word
    // ISBN. convex/lib/contactDetail.ts applies the same rule
    let chars: Vec<char> = lower.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if let Some(len) = year_range_len(&chars[i..]) {
            i += len;
            continue;
        }
        // a book's number after the word ISBN is skipped whole, when its
        // checksum holds
        if chars[i].is_ascii_digit() {
            let before: String = chars[..i].iter().collect();
            if before
                .trim_end_matches(|c: char| c.is_whitespace() || c == ':' || c == '-')
                .ends_with("isbn")
            {
                let mut j = i;
                while j < chars.len()
                    && (chars[j].is_ascii_digit() || matches!(chars[j], ' ' | '-'))
                {
                    j += 1;
                }
                let digits: Vec<u32> = chars[i..j].iter().filter_map(|c| c.to_digit(10)).collect();
                if valid_isbn(&digits) {
                    i = j;
                    continue;
                }
            }
        }
        // any bracket may start a number, except a bracket holding a single
        // unbroken run of 13 or more digits that does not begin with 0 (a
        // timestamp) and a bracket whose first non-space character is a letter
        if chars[i] == '(' {
            let mut k = i + 1;
            while chars.get(k) == Some(&' ') {
                k += 1;
            }
            if chars.get(k).is_some_and(|c| c.is_alphabetic()) {
                i += 1;
                continue;
            }
            let mut e = k;
            while chars.get(e).is_some_and(char::is_ascii_digit) {
                e += 1;
            }
            let mut close = e;
            while chars.get(close) == Some(&' ') {
                close += 1;
            }
            if e - k >= 13 && chars.get(k) != Some(&'0') && chars.get(close) == Some(&')') {
                i = close + 1;
                continue;
            }
        }
        let opens = matches!(chars[i], '0' | '+' | '(');
        let start_ok = opens
            && (i == 0
                || !(chars[i - 1].is_ascii_digit() || chars[i - 1] == '.' || chars[i - 1] == ','));
        if start_ok {
            let mut j = i;
            while j < chars.len()
                && (chars[j].is_ascii_digit()
                    || matches!(chars[j], ' ' | '.' | '-' | '(' | ')' | '+'))
            {
                j += 1;
            }
            // the run ends at its last digit
            let mut end = j;
            while end > i && !chars[end - 1].is_ascii_digit() {
                end -= 1;
            }
            let run = &chars[i..end];
            let digits: Vec<u32> = run.iter().filter_map(|c| c.to_digit(10)).collect();
            let whole_number = end >= chars.len() || !chars[end].is_ascii_alphanumeric();
            let separators = run.len() - digits.len();
            // a plain decimal such as 169.03500 has one dot and no other mark
            let decimal = run.iter().filter(|c| **c == '.').count() == 1 && separators == 1;
            if (7..=15).contains(&digits.len()) && whole_number && !decimal {
                return true;
            }
            i = j.max(i + 1);
            continue;
        }
        i += 1;
    }
    false
}

/// The length of a bracketed year range at the start of the text: two years
/// from 1000 to 2099 joined by a hyphen, an en dash or "to", with optional
/// spaces, in brackets ("(1886-1890)").
fn year_range_len(chars: &[char]) -> Option<usize> {
    fn year(chars: &[char], at: usize) -> Option<usize> {
        let digits: String = chars.get(at..at + 4)?.iter().collect();
        let value: u32 = digits.parse().ok()?;
        (digits.chars().all(|c| c.is_ascii_digit()) && (1000..=2099).contains(&value))
            .then_some(at + 4)
    }
    fn spaces(chars: &[char], mut at: usize) -> usize {
        while chars.get(at).is_some_and(|c| c.is_whitespace()) {
            at += 1;
        }
        at
    }
    if chars.first() != Some(&'(') {
        return None;
    }
    let mut at = spaces(chars, year(chars, 1)?);
    at = match chars.get(at) {
        Some('-' | '\u{2013}') => at + 1,
        Some('t') if chars.get(at + 1) == Some(&'o') => at + 2,
        _ => return None,
    };
    let at = year(chars, spaces(chars, at))?;
    (chars.get(at) == Some(&')')).then_some(at + 1)
}

/// Whether the digits form a valid ISBN-10 or ISBN-13 (its checksum holds).
fn valid_isbn(digits: &[u32]) -> bool {
    match digits.len() {
        10 => {
            digits
                .iter()
                .enumerate()
                .map(|(k, d)| d * (10 - k as u32))
                .sum::<u32>()
                % 11
                == 0
        }
        13 => {
            digits
                .iter()
                .enumerate()
                .map(|(k, d)| if k % 2 == 0 { *d } else { d * 3 })
                .sum::<u32>()
                % 10
                == 0
        }
        _ => false,
    }
}

/// A text folded as NFKC folds the forms that matter to the name screens:
/// full-width letters, digits and signs to their plain forms, and the
/// ideographic space to a space (convex/lib/placeNames.ts normalises with NFKC).
fn folded(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            '\u{FF01}'..='\u{FF5E}' => char::from_u32(c as u32 - 0xFEE0).unwrap_or(c),
            '\u{3000}' => ' ',
            _ => c,
        })
        .collect()
}

/// Whether a place's name reads as an address (a house number or a number in
/// words, a unit, a rural delivery), a care-of form, a number pattern (five or
/// more digits of any script, or four or more number words in a row), a web
/// address, a household or residence word or a person by title
/// (convex/lib/placeNames.ts, nameScreen).
fn name_reads_as_address_or_number(text: &str) -> bool {
    use std::sync::OnceLock;
    static PATTERNS: OnceLock<Vec<regex::Regex>> = OnceLock::new();
    let patterns = PATTERNS.get_or_init(|| {
        let street = "road|rd|street|st|avenue|ave|lane|ln|drive|dr|place|pl|crescent|cres|terrace|tce|way|close|court|ct|grove|parade|highway|hwy|boulevard|blvd|square|sq|quay|rise|heights|mews|esplanade|esp";
        let number = "zero|oh|o|one|two|three|four|five|six|seven|eight|nine|double|triple";
        let cardinal = CARDINAL;
        [
            format!(r"(?i)\b\d{{1,5}}[a-z]?(?:[/-]\d{{1,5}}[a-z]?)?,?\s+(?:[\p{{L}}'’-]+\s+){{1,3}}(?:{street})\b"),
            format!(r"(?i)\b(?:{cardinal})(?:[\s-]+(?:{cardinal}|and))*\s+(?:[\p{{L}}'’-]+\s+){{1,3}}(?:{street})\b"),
            r"(?i)\b(?:flat|unit|apartment|apt|po box|p\.o\. box|private bag|rd \d{1,2}\b|rural delivery \d{1,2}\b)".to_owned(),
            r"(?i)\bc\s*/\s*[-o]|\bcare\s+of\b".to_owned(),
            format!(r"(?i)\b(?:{number})\b(?:[\s,.-]+\b(?:{number})\b){{3,}}"),
            r"(?i)\b(?:ring|rang|call|phone|ph|tel|txt|text|mob|mobile|cell)\b\.?\s+(?:[\p{L}.]+\s+){0,2}(?:\d|zero|oh|one|two|three|four|five|six|seven|eight|nine)\b".to_owned(),
            r"(?i)\b(?:https?://|www\.)\S+|\b[\p{L}\p{N}-]+\.(?:com|org|net|nz|co|io|me|info|church|app|page|site)(?:\.[a-z]{2})?/\S+".to_owned(),
            r"(?i)\b(?:family home|family'?s (?:house|home)|(?:his|her|their|our|my) (?:house|home)|at home|lounge|garage|living room|sitting room|front room|bedroom|back ?yard|sleep-?out|granny flat|residence|wh[aā]nau whare|family whare)\b".to_owned(),
            r"\b(?:Mr|Mrs|Ms|Miss|MR|MRS)\.?\s+[A-Z]|\bRev(?:d)?\.?\s+[A-Z]\.\s".to_owned(),
        ]
        .iter()
        .filter_map(|p| regex::Regex::new(p).ok())
        .collect()
    });
    let text = folded(text);
    digits_of_any_script(&text) >= 5 || patterns.iter().any(|p| p.is_match(&text))
}

const CARDINAL: &str = "zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand";

/// The decimal digits of every script in a text (\p{Nd}).
fn digits_of_any_script(text: &str) -> usize {
    use std::sync::OnceLock;
    static ND: OnceLock<Option<regex::Regex>> = OnceLock::new();
    ND.get_or_init(|| regex::Regex::new(r"\p{Nd}").ok())
        .as_ref()
        .map_or_else(
            || text.chars().filter(char::is_ascii_digit).count(),
            |re| re.find_iter(text).count(),
        )
}

/// Why an import's label may not go out on the rules alone (no reviewer), or
/// None: the second screen above, then any digit of any script, a number in
/// words, a web address or a path, a possessive of a person (a saint's
/// possessive is not one), a person by title or after "with", or a home or
/// residence word in English or te reo Māori (convex/lib/placeNames.ts,
/// rulesLabelScreen).
fn rules_label_refusal(text: &str) -> Option<&'static str> {
    use std::sync::OnceLock;
    struct Screens {
        number_word: regex::Regex,
        url_or_path: regex::Regex,
        title: regex::Regex,
        with_person: regex::Regex,
        home: regex::Regex,
        rd: regex::Regex,
        worship_house: regex::Regex,
        possessive: regex::Regex,
        saint_before: regex::Regex,
    }
    static SCREENS: OnceLock<Option<Screens>> = OnceLock::new();
    let screens = SCREENS.get_or_init(|| {
        Some(Screens {
            number_word: regex::Regex::new(&format!(r"(?i)\b(?:{CARDINAL}|oh|double|triple)\b")).ok()?,
            url_or_path: regex::Regex::new(r"(?i)\bdot\s+(?:com|org|net|nz|co|io)\b|://|\bwww\.|[/\\@]|\b[\p{L}\p{N}-]+\.(?:com|org|net|nz|co|io|me|info|church|app|page|site|au|uk)\b").ok()?,
            title: regex::Regex::new(r"\b(?:Mr|Mrs|Ms|Miss|Mx|Dr|Rev|Revd|Pastor|Fr|Imam|Rabbi|Sheikh|Pandit|Whaea|Matua|Koro|Kuia)\.?\s+\p{Lu}").ok()?,
            with_person: regex::Regex::new(r"\b(?:with|hosted by|led by|run by)\s+(\p{Lu}[\p{Ll}\p{M}'’-]+)\s+\p{Lu}[\p{Ll}\p{M}'’-]+").ok()?,
            home: regex::Regex::new(r"(?i)\b(?:homes?|residences?|residential|house|houses|lounge|sitting[- ]room|living[- ]room|front[- ]room|garage|whare|k[aā]inga|wh[aā]nau|rural delivery)\b").ok()?,
            rd: regex::Regex::new(r"\bR\.?D\b").ok()?,
            worship_house: regex::Regex::new(r"(?i)\b(?:meeting[- ]house|house of (?:prayer|god|worship|the lord|praise)|whare karakia|whare k[aā]rakia|whare tapu|whare wh?akapono)\b").ok()?,
            possessive: regex::Regex::new(r"([\p{L}-]+)['’](s?)").ok()?,
            saint_before: regex::Regex::new(r"(?i)(?:^|[\s(])(?:st|saint|sainte|ste|sts|saints|san|santa|santo|são|sankt|our lady of)\.?\s+$").ok()?,
        })
    });
    if name_reads_as_address_or_number(text) || reads_as_personal_detail(text) {
        return Some("an address, a number or a personal detail");
    }
    let Some(s) = screens.as_ref() else {
        return Some("the name screens did not compile");
    };
    let t = folded(text);
    if digits_of_any_script(&t) > 0 {
        return Some("a digit");
    }
    if s.number_word.is_match(&t) {
        return Some("a number in words");
    }
    if s.url_or_path.is_match(&t) {
        return Some("a web address or a path");
    }
    const NOT_A_PERSON: &[&str] = &[
        "god", "christ", "jesus", "jehovah", "lord", "people", "women", "woman", "men", "children",
        "seamen", "sailors", "soldiers", "friends", "workers", "pilgrims", "martyrs", "apostles",
        "saints", "mariners", "nurses", "miners", "citizens", "king", "shepherd", "lady",
    ];
    for caps in s.possessive.captures_iter(&t) {
        let (Some(whole), Some(word), Some(s_part)) = (caps.get(0), caps.get(1), caps.get(2))
        else {
            continue;
        };
        // an apostrophe inside a word ("O'Brien", "Hawai'i") is not a possessive
        if t[whole.end()..]
            .chars()
            .next()
            .is_some_and(char::is_alphanumeric)
        {
            continue;
        }
        let w = word.as_str();
        if s_part.as_str().is_empty() && !w.to_lowercase().ends_with('s') {
            continue;
        }
        if NOT_A_PERSON.contains(&w.to_lowercase().as_str()) {
            continue;
        }
        if s.saint_before.is_match(&t[..word.start()]) {
            continue;
        }
        return Some("a possessive of a person");
    }
    if s.title.is_match(&t) {
        return Some("a person by title");
    }
    if let Some(caps) = s.with_person.captures(&t) {
        let first = caps.get(1).map_or("", |m| m.as_str());
        if ![
            "St", "Saint", "Holy", "Christ", "Our", "All", "The", "God", "Jesus",
        ]
        .contains(&first)
        {
            return Some("a person's name");
        }
    }
    let plain = s.worship_house.replace_all(&t, " ");
    if s.home.is_match(&plain) || s.rd.is_match(&plain) {
        return Some("a home or residence word");
    }
    None
}

/// Whether a link may be published: an http(s) URL with no account part,
/// whose text, decoded, reads as no personal detail.
fn publishable_link(link: &str) -> bool {
    let lower = link.to_lowercase();
    let rest = if let Some(r) = lower.strip_prefix("https://") {
        r
    } else if let Some(r) = lower.strip_prefix("http://") {
        r
    } else {
        return false;
    };
    if link.chars().any(char::is_whitespace) || rest.is_empty() {
        return false;
    }
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.contains('@') {
        return false;
    }
    !reads_as_personal_detail(&percent_decoded(rest))
}

/// The decimal places each stated precision keeps (PRECISIONS in
/// convex/lib/placeChangeRelease.ts, by its words; the two move together).
const PRECISION_DECIMALS: &[(&str, i32)] = &[
    ("about 1 km (0.01 degree)", 2),
    ("about 10 km (0.1 degree)", 1),
];

/// Whether a location is rounded to the stated precision: the precision is
/// one the release states, and both coordinates hold no more decimal places
/// than it keeps.
fn generalised_at(location: Option<&Value>, precision: &str) -> bool {
    let Some(decimals) = PRECISION_DECIMALS
        .iter()
        .find(|(words, _)| *words == precision)
        .map(|(_, d)| *d)
    else {
        return false;
    };
    let scale = 10f64.powi(decimals);
    let rounded = |key: &str| {
        location
            .and_then(|l| l.get(key))
            .and_then(Value::as_f64)
            .is_some_and(|x| x.is_finite() && ((x * scale) - (x * scale).round()).abs() < 1e-6)
    };
    rounded("lat") && rounded("lon")
}

/// Field names an object carries outside the allowed list.
fn unknown_fields<'a>(object: &'a Map<String, Value>, allowed: &[&str]) -> Vec<&'a str> {
    object
        .keys()
        .map(String::as_str)
        .filter(|k| !allowed.contains(k))
        .collect()
}

/// Every reason a row carries text that a release bundle must not hold:
/// a field outside the published schema, at any level; a facet value outside
/// its vocabulary; a link that is not a plain URL or reads as a personal
/// detail; or, in lane 3, a place's name.
fn row_publication_refusals(
    row: &Map<String, Value>,
    denominations: &BTreeSet<String>,
) -> Vec<String> {
    let mut found = Vec::new();
    fn fields(
        found: &mut Vec<String>,
        where_: &str,
        object: Option<&Map<String, Value>>,
        allowed: &[&str],
    ) {
        if let Some(object) = object {
            for name in unknown_fields(object, allowed) {
                found.push(format!("{where_}{name}"));
            }
        }
    }
    fields(&mut found, "", Some(row), ROW_FIELDS);
    let lane = row.get("lane").and_then(Value::as_i64);
    let lane_three = lane == Some(3);
    // an import released on the rules alone (no reviewer): its label passes the
    // rules-label screen, or a reviewer confirms it first (round 5 repair)
    let on_rules = row.get("author_kind").and_then(Value::as_str) == Some("import")
        && row.get("review_state").and_then(Value::as_str) == Some("not yet reviewed");
    let rules_refusal = |v: &str| -> Option<String> {
        on_rules
            .then(|| rules_label_refusal(v))
            .flatten()
            .map(|why| {
                format!("an import's name released on the rules with no reviewer that holds {why}")
            })
    };
    fields(
        &mut found,
        "source_claim.",
        row.get("source_claim").and_then(Value::as_object),
        SOURCE_CLAIM_FIELDS,
    );
    // the source's record, release, licence and attribution are published as
    // given, so none may hold an email address, a telephone number or another
    // personal detail
    for (name, value) in row
        .get("source_claim")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
    {
        let publishable = matches!(value.as_str(), Some(v) if !reads_as_personal_detail(v));
        if !publishable {
            found.push(format!(
                "source_claim.{name} that is not text or reads as a personal detail"
            ));
        }
    }
    fields(
        &mut found,
        "decision.",
        row.get("decision").and_then(Value::as_object),
        DECISION_FIELDS,
    );
    fields(
        &mut found,
        "location.",
        row.get("location").and_then(Value::as_object),
        LOCATION_FIELDS,
    );
    let release = row.get("release").and_then(Value::as_object);
    fields(&mut found, "release.", release, RELEASE_FIELDS);
    let generalised = release
        .and_then(|r| r.get("generalised"))
        .and_then(Value::as_object);
    fields(
        &mut found,
        "release.generalised.",
        generalised,
        GENERALISED_FIELDS,
    );
    fields(
        &mut found,
        "release.generalised.location.",
        generalised
            .and_then(|g| g.get("location"))
            .and_then(Value::as_object),
        LOCATION_FIELDS,
    );
    for check in row
        .get("checklist")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        fields(&mut found, "checklist[].", check.as_object(), CHECK_FIELDS);
    }
    for event in row
        .get("events")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        fields(&mut found, "events[].", event.as_object(), EVENT_FIELDS);
    }
    for entry in row
        .get("proposal")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let object = entry.as_object();
        fields(&mut found, "proposal[].", object, PROPOSAL_FIELDS);
        let facet = entry.get("facet").and_then(Value::as_str).unwrap_or("");
        if !FACETS.contains(&facet) {
            found.push(format!(
                "a proposal entry of facet {facet:?}, which no vocabulary holds"
            ));
            continue;
        }
        if facet == "name" {
            if lane_three {
                found.push("a place's name (lane 3 publishes none)".to_owned());
            } else if entry
                .get("value")
                .and_then(Value::as_str)
                .is_some_and(|v| reads_as_personal_detail(v) || name_reads_as_address_or_number(v))
            {
                found.push(
                    "a name that reads as an address, a number or a personal detail".to_owned(),
                );
            } else if let Some(why) = entry
                .get("value")
                .and_then(Value::as_str)
                .and_then(rules_refusal)
            {
                found.push(why);
            }
        } else if let Some(value) = entry.get("value") {
            let ok = value
                .as_str()
                .is_some_and(|v| vocabulary_value(facet, v, denominations));
            if !ok {
                found.push(format!(
                    "a {facet} value outside its vocabulary (publish its value_hash)"
                ));
            }
        }
        for link in entry
            .get("evidence")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            if lane_three {
                found.push("evidence links (lane 3 publishes none)".to_owned());
                break;
            }
            if !link.as_str().is_some_and(publishable_link) {
                found.push(
                    "an evidence link that is not a plain URL or reads as a personal detail"
                        .to_owned(),
                );
            }
        }
    }
    if let Some(label) = row.get("place_label").filter(|l| !l.is_null()) {
        if lane_three {
            found.push("a place's name in place_label (lane 3 publishes none)".to_owned());
        } else if label.as_str().is_some_and(reads_as_personal_detail) {
            found.push("a place_label that reads as a personal detail".to_owned());
        } else if label.as_str().is_some_and(name_reads_as_address_or_number) {
            found.push("a place_label that reads as an address or a number".to_owned());
        } else if let Some(why) = label.as_str().and_then(rules_refusal) {
            found.push(why);
        }
    }
    found
}

/// The optional place_changes.jsonl member: the manifest's serials equal the
/// file's, and each row is a released change, accepted, outside lane 3
/// (or alone at a generalised location), with no failed check and with its opening, acceptance and release events.
fn verify_place_changes(
    manifest: &Map<String, Value>,
    listed: &BTreeSet<String>,
    file_bytes: &BTreeMap<String, Vec<u8>>,
    errors: &mut Vec<CheckError>,
) {
    let declared = manifest.get("included_place_change_serials");
    match (declared, listed.contains(PLACE_CHANGES_FILE)) {
        (None, false) => return,
        (None, true) => {
            push_error(
                errors,
                "place_changes",
                Some(PLACE_CHANGES_FILE),
                "the manifest lists place_changes.jsonl but names no included_place_change_serials",
            );
            return;
        }
        (Some(_), false) => {
            push_error(
                errors,
                "place_changes",
                Some("export_manifest.json"),
                "included_place_change_serials is named but place_changes.jsonl is not listed",
            );
            return;
        }
        (Some(_), true) => {}
    }
    let Some(items) = declared.and_then(Value::as_array) else {
        push_error(
            errors,
            "place_changes",
            Some("export_manifest.json"),
            "included_place_change_serials must be an array of integers",
        );
        return;
    };
    let declared: BTreeSet<i64> = items.iter().filter_map(Value::as_i64).collect();
    let rows = read_jsonl_objects(
        PLACE_CHANGES_FILE,
        file_bytes.get(PLACE_CHANGES_FILE),
        errors,
    );
    let mut serials = BTreeSet::new();
    let denominations = denomination_words();
    for row in &rows {
        let Some(serial) = row.get("change_serial").and_then(Value::as_i64) else {
            push_error(
                errors,
                "place_changes",
                Some(PLACE_CHANGES_FILE),
                "a row carries no integer change_serial",
            );
            continue;
        };
        if !serials.insert(serial) {
            push_error(
                errors,
                "place_changes",
                Some(PLACE_CHANGES_FILE),
                format!("change {serial} appears more than once"),
            );
        }
        let state = row.get("state").and_then(Value::as_str);
        if state != Some("released") {
            push_error(
                errors,
                "place_changes",
                Some(PLACE_CHANGES_FILE),
                format!("change {serial} is {state:?}, not released"),
            );
        }
        let outcome = row
            .get("decision")
            .and_then(|decision| decision.get("outcome"))
            .and_then(Value::as_str);
        if outcome != Some("accepted") {
            push_error(
                errors,
                "place_changes",
                Some(PLACE_CHANGES_FILE),
                format!("change {serial} carries no accepted decision"),
            );
        }
        if row.get("release").and_then(Value::as_object).is_none() {
            push_error(
                errors,
                "place_changes",
                Some(PLACE_CHANGES_FILE),
                format!("change {serial} carries no release"),
            );
        }
        // lane 3 is never released in a batch; the lead releases one such
        // change alone, at a generalised location whose precision it states
        if row.get("lane").and_then(Value::as_i64) == Some(3) {
            let generalised = row
                .get("location_precision")
                .and_then(Value::as_str)
                .is_some_and(|p| generalised_at(row.get("location"), p));
            if !generalised || declared.len() != 1 {
                push_error(
                    errors,
                    "place_changes",
                    Some(PLACE_CHANGES_FILE),
                    format!(
                        "change {serial} is in lane 3, which is released only alone and at a generalised location"
                    ),
                );
            }
        }
        // the release's own record of the generalised location is rounded to
        // the precision it states, as the row's location is
        if let Some(generalised) = row
            .get("release")
            .and_then(|release| release.get("generalised"))
            .filter(|g| !g.is_null())
        {
            let rounded = generalised
                .get("precision")
                .and_then(Value::as_str)
                .is_some_and(|p| generalised_at(generalised.get("location"), p));
            if !rounded {
                push_error(
                    errors,
                    "place_changes",
                    Some(PLACE_CHANGES_FILE),
                    format!(
                        "change {serial} records a generalised location that is not rounded to its stated precision"
                    ),
                );
            }
        }
        // no text a person typed is published: every field outside the
        // published schema is refused by name, in any lane
        let refusals = row_publication_refusals(row, &denominations);
        if !refusals.is_empty() {
            push_error(
                errors,
                "place_changes",
                Some(PLACE_CHANGES_FILE),
                format!(
                    "change {serial} carries text a release bundle never holds: {}",
                    refusals.join(", ")
                ),
            );
        }
        // a personal detail (c8 flagged or failed) is never released, in any lane
        let personal = row
            .get("checklist")
            .and_then(Value::as_array)
            .is_some_and(|checks| {
                checks.iter().any(|entry| {
                    entry.get("check").and_then(Value::as_str) == Some("C8")
                        && matches!(
                            entry.get("result").and_then(Value::as_str),
                            Some("flag" | "fail")
                        )
                })
            });
        if personal {
            push_error(
                errors,
                "place_changes",
                Some(PLACE_CHANGES_FILE),
                format!("change {serial} holds a personal detail (C8) and is never released"),
            );
        }
        let failed = row
            .get("checklist")
            .and_then(Value::as_array)
            .map(|checks| {
                checks.is_empty()
                    || checks.iter().any(|entry| {
                        // a failed check of c1 to c7 that a reviewer overrode
                        // (the reason stays on the backend) does not block the release
                        let overridden = entry.get("overridden").and_then(Value::as_bool)
                            == Some(true)
                            && entry
                                .get("check")
                                .and_then(Value::as_str)
                                .is_some_and(|c| !matches!(c, "C8" | "C9"));
                        entry.get("result").and_then(Value::as_str) == Some("fail") && !overridden
                    })
            })
            .unwrap_or(true);
        if failed {
            push_error(
                errors,
                "place_changes",
                Some(PLACE_CHANGES_FILE),
                format!("change {serial} has a failed check or no checklist"),
            );
        }
        let kinds: BTreeSet<&str> = row
            .get("events")
            .and_then(Value::as_array)
            .map(|events| {
                events
                    .iter()
                    .filter_map(|event| event.get("kind").and_then(Value::as_str))
                    .collect()
            })
            .unwrap_or_default();
        for kind in ["opened", "accepted", "released"] {
            if !kinds.contains(kind) {
                push_error(
                    errors,
                    "place_changes",
                    Some(PLACE_CHANGES_FILE),
                    format!("change {serial} has no {kind} event"),
                );
            }
        }
    }
    if serials != declared {
        push_error(
            errors,
            "membership",
            Some(PLACE_CHANGES_FILE),
            "the set of change_serial in place_changes.jsonl does not equal \
             included_place_change_serials",
        );
    }
}

/// Read every non-empty line of a `.jsonl` file already loaded into memory
/// as a JSON object, reporting a parse failure against `filename` rather
/// than panicking. Absent bytes (the file was already reported missing)
/// yield no rows.
fn read_jsonl_objects(
    filename: &'static str,
    bytes: Option<&Vec<u8>>,
    errors: &mut Vec<CheckError>,
) -> Vec<Map<String, Value>> {
    let Some(bytes) = bytes else {
        return Vec::new();
    };
    let mut rows = Vec::new();
    for (index, line) in split_nonempty_lines(bytes) {
        match serde_json::from_str::<Value>(line) {
            Ok(Value::Object(object)) => rows.push(object),
            Ok(_) => push_error(
                errors,
                "membership",
                Some(filename),
                format!("line {index} is not a JSON object"),
            ),
            Err(error) => push_error(
                errors,
                "membership",
                Some(filename),
                format!("line {index} is not valid JSON: {error}"),
            ),
        }
    }
    rows
}

/// Non-empty, 1-indexed lines of a byte buffer, tolerant of a trailing
/// newline (which yields no extra empty line) and of invalid UTF-8 (lossily
/// decoded, since a decoding error will already have been reported by the
/// sha256/byte_length check).
// the newest row by created_at, equal times falling back to the greater id,
// so the choice never depends on row order (newestFirst in
// convex/lib/exportEligibility.ts)
fn newest_row<'a>(
    rows: impl Iterator<Item = &'a Map<String, Value>>,
    id_field: &str,
) -> Option<&'a Map<String, Value>> {
    rows.max_by(|a, b| {
        let created = |row: &Map<String, Value>| {
            row.get("created_at")
                .and_then(Value::as_f64)
                .unwrap_or(f64::MIN)
        };
        let id = |row: &'a Map<String, Value>| row.get(id_field).and_then(Value::as_str);
        created(a)
            .partial_cmp(&created(b))
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| id(a).cmp(&id(b)))
    })
}

fn split_nonempty_lines(bytes: &[u8]) -> Vec<(usize, &str)> {
    let text = match std::str::from_utf8(bytes) {
        Ok(text) => text,
        Err(_) => return Vec::new(),
    };
    text.split('\n')
        .enumerate()
        .filter(|(_, line)| !line.is_empty())
        .map(|(index, line)| (index + 1, line))
        .collect()
}

/// The number of JSONL lines, or the number of CSV data rows (header
/// excluded, quoted newlines respected), for a file the manifest names.
/// `None` when the filename is neither, so the caller skips the check.
fn count_records(filename: &str, bytes: &[u8]) -> Result<Option<usize>> {
    if filename.ends_with(".jsonl") {
        Ok(Some(split_nonempty_lines(bytes).len()))
    } else if filename.ends_with(".csv") {
        let mut reader = csv::ReaderBuilder::new().flexible(true).from_reader(bytes);
        let mut count = 0usize;
        for record in reader.records() {
            record.with_context(|| format!("reading CSV records from {filename}"))?;
            count += 1;
        }
        Ok(Some(count))
    } else {
        Ok(None)
    }
}

fn string_field_set(rows: &[Map<String, Value>], field: &str) -> BTreeSet<String> {
    rows.iter()
        .filter_map(|row| row.get(field).and_then(Value::as_str))
        .map(str::to_owned)
        .collect()
}

fn manifest_string_array(manifest: &Map<String, Value>, field: &str) -> BTreeSet<String> {
    manifest
        .get(field)
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}

fn print_verify_text(report: &ExportVerifyReport) {
    if report.valid {
        println!(
            "ok {} {}",
            report.export_batch_id.as_deref().unwrap_or("-"),
            report.manifest_hash.as_deref().unwrap_or("-")
        );
    } else {
        println!("pow export verify: invalid bundle");
        for error in &report.errors {
            match &error.file {
                Some(file) => println!(
                    "- [{}] {}: {}",
                    error.check,
                    file,
                    terminal_safe(&error.message)
                ),
                None => println!("- [{}] {}", error.check, terminal_safe(&error.message)),
            }
        }
    }
    for note in &report.notes {
        println!("note: {}", terminal_safe(note));
    }
}

// ---- open cases (docs/development/open-cases.md) ---------------------------
// the mirror of convex/lib/openCaseScreen.ts (screenOpenCase): one
// fail-closed screen; both read schemas/fixtures/open-case-screen.v2.json

const OPEN_CASE_SCREEN_VERSION: &str = "open-case-screen.v2";
const OPEN_CASE_COUNTRIES: [&str; 1] = ["NZ"];
const OPEN_CASE_TRADITIONS: [&str; 10] = [
    "christian",
    "muslim",
    "hindu",
    "buddhist",
    "jewish",
    "sikh",
    "shinto",
    "taoist",
    "other",
    "unknown",
];
const OPEN_CASE_PRECISIONS: [&str; 4] = ["exact", "street", "area", "reviewer_placed"];
const OPEN_CASE_VENUES: [&str; 5] = [
    "worship_building",
    "marae",
    "whare_karakia",
    "shared_venue",
    "home",
];
/// The sensitivity queues that let a case out; a missing queue holds.
const OPEN_CASE_OPEN_QUEUES: [&str; 2] = ["none", "public"];
const OPEN_CASE_HOLD_ORDER: [&str; 7] = [
    "private_home",
    "source_withholds",
    "sensitivity_private",
    "worship_concealed",
    "jurisdiction_not_cleared",
    "venue_unknown",
    "unclassifiable",
];
const OPEN_CASE_REASONS: [&str; 8] = [
    "not_yet_checked",
    "location_coarse",
    "location_street",
    "evidence_thin",
    "name_unconfirmed",
    "status_unknown",
    "identity_unresolved",
    "venue_unknown",
];
/// The credit table (convex/lib/openCaseContract.ts, SOURCE_CREDIT_LABELS):
/// a source is credited by a key, and its public label comes from here only.
const OPEN_CASE_SOURCE_CREDITS: [(&str, &str); 6] = [
    ("public_directory", "a public directory"),
    ("denomination_list", "a denomination's own list"),
    ("news_report", "a news report"),
    ("community_listing", "a community listing"),
    ("project_search", "the project's own search"),
    ("synthetic", "a synthetic test source"),
];
const OPEN_CASE_CONTRIBUTOR_LABEL: &str = "a contributor";
const OPEN_CASE_JITTER_RADIUS_M: f64 = 5000.0;
/// A case's status (convex/lib/openCaseContract.ts, OPEN_CASE_STATUSES); a
/// historic case is at area precision only.
const OPEN_CASE_STATUSES: [&str; 3] = ["unverified", "uncertain", "historic"];
const OPEN_CASE_EXPORT_KEYS: [&str; 20] = [
    "case_id",
    "state",
    "screen_version",
    "origin",
    "name",
    "area_label",
    "tradition",
    "country_code",
    "location_precision",
    "centre",
    "radius_m",
    "venue_type",
    "source_withholds",
    "sensitivity_queue",
    "worship_prohibited",
    "community_requests",
    "reasons",
    "credit",
    "status",
    "opened",
];

/// The c9 words (convex/lib/placeChangeChecks.ts, holdsSensitiveWords),
/// read in the text as given and after NFKC normalisation, as TypeScript does.
fn open_case_sensitive_words(text: &str) -> bool {
    use std::sync::OnceLock;
    use unicode_normalization::UnicodeNormalization;
    static WORDS: OnceLock<regex::Regex> = OnceLock::new();
    let words = WORDS.get_or_init(|| {
        regex::Regex::new(r"(?i)\b(restricted|w[aā]hi tapu|secret|private residence|house church in a home|do not publish|sacred site)\b")
            .expect("the sensitive-word pattern compiles")
    });
    let normal: String = text.nfkc().collect();
    words.is_match(text) || words.is_match(&normal)
}

/// Whether a name or a label reads as a home, a household, an address or a
/// person, in the text as given or after NFKC normalisation.
fn open_case_text_holds(text: &str) -> bool {
    use unicode_normalization::UnicodeNormalization;
    let normal: String = text.nfkc().collect();
    if open_case_worship_name(&normal) {
        return open_case_worship_name_holds(&normal);
    }
    [text, normal.as_str()]
        .iter()
        .any(|t| rules_label_refusal(t).is_some() || reads_as_personal_detail(t))
}

/// The open-case screen's worship-name rule (convex/lib/openCaseScreen.ts,
/// WORSHIP_TERM, DWELLING, PERSON_TITLE): a name that carries a worship term
/// is not held for its number words, digits, possessives or "house", only for
/// an address, a care-of form, a long number, a web address, a telephone
/// number, a household, a personal detail, a dwelling phrase or a person by title.
struct OpenCaseWorshipScreens {
    worship: regex::Regex,
    dwelling: regex::Regex,
    title: regex::Regex,
}

fn open_case_worship_screens() -> Option<&'static OpenCaseWorshipScreens> {
    use std::sync::OnceLock;
    static SCREENS: OnceLock<Option<OpenCaseWorshipScreens>> = OnceLock::new();
    SCREENS
        .get_or_init(|| {
            Some(OpenCaseWorshipScreens {
                worship: regex::Regex::new(r"(?i)\b(?:church|chapel|cathedral|basilica|minster|abbey|priory|monastery|convent|friary|oratory|kirk|tabernacle|parish|congregation|fellowship|assembly|temple|mosque|masjid|musalla|gurdwara|gurudwara|mandir|synagogue|shul|marae|whare\s+karakia|whare\s+k[aā]rakia|meeting[- ]house|kingdom\s+hall|gospel\s+hall|mission\s+hall|church\s+hall|ward|stake|corps|citadel|vihara|pagoda|shrine|ashram)\b").ok()?,
                dwelling: regex::Regex::new(r"(?i)\b(?:family|private|our|my|his|her|their)\s+(?:homes?|houses?|residences?|flat|apartment|lounge|garage)\b|\bhome\s+(?:church|group|fellowship|meeting)\b|\bhouse\s+group\b").ok()?,
                title: regex::Regex::new(r"\b(?:Mr|Mrs|Ms|Miss|Mx|Dr|Rev|Revd|Pastor|Fr|Imam|Rabbi|Sheikh|Pandit|Whaea|Matua|Koro|Kuia)\.?\s+\p{Lu}").ok()?,
            })
        })
        .as_ref()
}

fn open_case_worship_name(text: &str) -> bool {
    open_case_worship_screens().is_some_and(|s| s.worship.is_match(text))
}

fn open_case_worship_name_holds(text: &str) -> bool {
    let Some(s) = open_case_worship_screens() else {
        return true;
    };
    name_reads_as_address_or_number(text)
        || reads_as_personal_detail(text)
        || s.dwelling.is_match(text)
        || s.title.is_match(text)
}

/// A flag holds unless it is plainly false: a missing or null flag holds.
fn open_case_flag_holds(value: Option<&Value>) -> bool {
    !matches!(value, Some(Value::Bool(false)))
}

/// A venue nobody classified: missing, null or "unknown".
fn open_case_venue_unknown(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => true,
        Some(Value::String(v)) => v == "unknown",
        Some(_) => false,
    }
}

/// The screen's policy for a venue nobody classified (convex/lib/openCaseContract.ts,
/// ScreenPolicy): `area_only` by default, out at area precision only (5 km or more,
/// never a street pin or a point); `hold` keeps it for a reviewer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum OpenCaseVenuePolicy {
    Hold,
    AreaOnly,
}

#[cfg(test)]
impl OpenCaseVenuePolicy {
    fn from_value(policy: Option<&Value>) -> Self {
        match policy
            .and_then(|p| p.get("unknown_venue"))
            .and_then(Value::as_str)
        {
            Some("hold") => Self::Hold,
            _ => Self::AreaOnly,
        }
    }
}

/// The open-case screen under the default policy.
#[cfg(test)]
fn open_case_screen(input: &Map<String, Value>) -> (bool, Vec<&'static str>) {
    let (public, codes, _) = open_case_screen_with(input, OpenCaseVenuePolicy::AreaOnly);
    (public, codes)
}

/// The open-case screen: `(public, hold codes in their fixed order, area only)`.
fn open_case_screen_with(
    input: &Map<String, Value>,
    policy: OpenCaseVenuePolicy,
) -> (bool, Vec<&'static str>, bool) {
    let mut codes: BTreeSet<&'static str> = BTreeSet::new();
    let text = |key: &str| -> Option<String> {
        match input.get(key) {
            None | Some(Value::Null) => Some(String::new()),
            Some(Value::String(s)) => Some(s.trim().to_owned()),
            Some(_) => None,
        }
    };
    let name = text("name");
    let label = text("area_label");
    match (&name, &label) {
        (Some(n), Some(l))
            if !n.is_empty()
                && n.encode_utf16().count() <= 200
                && l.encode_utf16().count() <= 120 => {}
        _ => {
            codes.insert("unclassifiable");
        }
    }
    if !matches!(input.get("tradition"), Some(Value::String(t)) if OPEN_CASE_TRADITIONS.contains(&t.as_str()))
    {
        codes.insert("unclassifiable");
    }
    if !matches!(input.get("location_precision"), Some(Value::String(p)) if OPEN_CASE_PRECISIONS.contains(&p.as_str()))
    {
        codes.insert("unclassifiable");
    }
    let venue = input.get("venue_type");
    let venue_unknown = open_case_venue_unknown(venue);
    if !venue_unknown
        && !matches!(venue, Some(Value::String(v)) if OPEN_CASE_VENUES.contains(&v.as_str()))
    {
        codes.insert("unclassifiable");
    }
    let country = match input.get("country_code") {
        Some(Value::String(c)) => c.trim().to_uppercase(),
        _ => String::new(),
    };
    if country.len() != 2 || !country.chars().all(|c| c.is_ascii_uppercase()) {
        codes.insert("unclassifiable");
    } else if !OPEN_CASE_COUNTRIES.contains(&country.as_str()) {
        codes.insert("jurisdiction_not_cleared");
    }
    let home_venue = matches!(venue, Some(Value::String(v)) if v == "home");
    let name_holds = name
        .as_deref()
        .is_some_and(|n| !n.is_empty() && open_case_text_holds(n));
    let label_holds = label
        .as_deref()
        .is_some_and(|l| !l.is_empty() && open_case_text_holds(l));
    if home_venue || name_holds || label_holds {
        codes.insert("private_home");
    }
    let area_only = venue_unknown && policy == OpenCaseVenuePolicy::AreaOnly;
    if venue_unknown && !area_only {
        codes.insert("venue_unknown");
    }
    if open_case_flag_holds(input.get("source_withholds")) {
        codes.insert("source_withholds");
    }
    if open_case_flag_holds(input.get("worship_prohibited")) {
        codes.insert("worship_concealed");
    }
    if !matches!(input.get("sensitivity_queue"), Some(Value::String(q)) if OPEN_CASE_OPEN_QUEUES.contains(&q.as_str()))
    {
        codes.insert("sensitivity_private");
    }
    let sensitive = name.as_deref().is_some_and(open_case_sensitive_words)
        || label.as_deref().is_some_and(open_case_sensitive_words);
    if sensitive {
        codes.insert("sensitivity_private");
    }
    let ordered: Vec<&'static str> = OPEN_CASE_HOLD_ORDER
        .iter()
        .copied()
        .filter(|c| codes.contains(c))
        .collect();
    let public = ordered.is_empty();
    (public, ordered, public && area_only)
}

/// Why a row's credit may not go out: a source must name a key from the
/// credit table and carry that key's label; a contributor carries the
/// contributor label; an anonymous credit carries none. No other text.
fn open_case_credit_refusal(credit: Option<&Value>) -> Option<String> {
    let Some(Value::Object(credit)) = credit else {
        return Some("has no structured credit".to_owned());
    };
    if let Some(key) = unknown_fields(credit, &["kind", "key", "label"]).first() {
        return Some(format!(
            "has a credit field {key} outside kind, key and label"
        ));
    }
    let key = credit.get("key").unwrap_or(&Value::Null);
    let label = credit.get("label").unwrap_or(&Value::Null);
    let ok = match credit.get("kind").and_then(Value::as_str) {
        Some("source") => OPEN_CASE_SOURCE_CREDITS
            .iter()
            .any(|(k, l)| key.as_str() == Some(*k) && label.as_str() == Some(*l)),
        Some("contributor") => key.is_null() && label.as_str() == Some(OPEN_CASE_CONTRIBUTOR_LABEL),
        Some("anonymous") => key.is_null() && label.is_null(),
        _ => false,
    };
    (!ok).then(|| "has a credit that is not a key and label from the credit table".to_owned())
}

/// Why an exported open-case row may not go out: an unknown or missing key,
/// a state other than open_case, an old screen version, a withholding field
/// that is not clear, a name, label, tradition, precision or reason the
/// screen would not let out, a community request not applied as recorded,
/// or a credit outside the credit table.
fn open_case_row_refusals(row: &Map<String, Value>) -> Vec<String> {
    let mut out = Vec::new();
    for key in unknown_fields(row, &OPEN_CASE_EXPORT_KEYS) {
        out.push(format!(
            "carries the field {key}, which an open-case row never holds"
        ));
    }
    for key in OPEN_CASE_EXPORT_KEYS {
        if !row.contains_key(key) {
            out.push(format!("lacks the field {key}"));
        }
    }
    if row.get("state").and_then(Value::as_str) != Some("open_case") {
        out.push("is not marked state open_case".to_owned());
    }
    if row.get("screen_version").and_then(Value::as_str) != Some(OPEN_CASE_SCREEN_VERSION) {
        out.push(format!("was not screened under {OPEN_CASE_SCREEN_VERSION}"));
    }
    // the community requests applied: mask and jitter only (a removed case
    // is never exported), each once, in order
    let requests: Option<Vec<&str>> = match row.get("community_requests") {
        Some(Value::Array(items)) => items.iter().map(Value::as_str).collect(),
        _ => None,
    };
    let requests = match requests {
        Some(list)
            if list.iter().all(|k| *k == "mask" || *k == "jitter")
                && list.windows(2).all(|w| w[0] < w[1]) =>
        {
            list
        }
        _ => {
            out.push("has community requests other than mask and jitter, once each".to_owned());
            Vec::new()
        }
    };
    let masked = requests.contains(&"mask");
    let jittered = requests.contains(&"jitter");
    let venue_unknown = open_case_venue_unknown(row.get("venue_type"));
    // the row's own fields through the mirrored screen. a masked case
    // carries name null, and is screened on its label and fields alone; a
    // venue nobody classified is screened under the area_only policy and
    // must then be at area precision with the reason venue_unknown
    let mut screened: Map<String, Value> = [
        "name",
        "area_label",
        "tradition",
        "location_precision",
        "country_code",
        "venue_type",
        "source_withholds",
        "sensitivity_queue",
        "worship_prohibited",
    ]
    .iter()
    .filter_map(|key| {
        row.get(*key)
            .map(|value| ((*key).to_owned(), value.clone()))
    })
    .collect();
    match row.get("name") {
        Some(Value::Null) if masked => {
            screened.insert("name".to_owned(), Value::String("masked".to_owned()));
        }
        Some(Value::Null) => out.push("has name null but no mask request".to_owned()),
        Some(Value::String(_)) if masked => {
            out.push("names a case its community asked to mask".to_owned());
        }
        _ => {}
    }
    let policy = if venue_unknown {
        OpenCaseVenuePolicy::AreaOnly
    } else {
        OpenCaseVenuePolicy::Hold
    };
    let (public, codes, _) = open_case_screen_with(&screened, policy);
    if !public {
        out.push(format!(
            "is held by the open-case screen ({})",
            codes.join(", ")
        ));
    }
    let precision = row.get("location_precision").and_then(Value::as_str);
    let radius = row.get("radius_m").and_then(Value::as_f64).unwrap_or(0.0);
    if (jittered || venue_unknown)
        && (precision != Some("area") || radius < OPEN_CASE_JITTER_RADIUS_M)
    {
        out.push(format!(
            "is jittered or of unknown venue but not at area precision of {OPEN_CASE_JITTER_RADIUS_M} m or more"
        ));
    }
    match row.get("reasons") {
        Some(Value::Array(reasons))
            if reasons
                .iter()
                .all(|r| r.as_str().is_some_and(|r| OPEN_CASE_REASONS.contains(&r))) =>
        {
            let carries = reasons.iter().any(|r| r.as_str() == Some("venue_unknown"));
            if venue_unknown && !carries {
                out.push("is of unknown venue without the reason venue_unknown".to_owned());
            }
        }
        _ => out.push("has a reason outside the open-case codes".to_owned()),
    }
    if let Some(refusal) = open_case_credit_refusal(row.get("credit")) {
        out.push(refusal);
    }
    match row.get("status").and_then(Value::as_str) {
        Some("historic") if precision != Some("area") => {
            out.push("is historic but not at area precision".to_owned());
        }
        Some(status) if OPEN_CASE_STATUSES.contains(&status) => {}
        _ => out.push("has a status other than unverified, uncertain or historic".to_owned()),
    }
    out
}

fn verify_open_cases(
    manifest: &Map<String, Value>,
    listed: &BTreeSet<String>,
    file_bytes: &BTreeMap<String, Vec<u8>>,
    errors: &mut Vec<CheckError>,
) {
    let scope = manifest
        .get("open_case_scope")
        .and_then(Value::as_str)
        .unwrap_or("analysis");
    if !listed.contains(OPEN_CASES_FILE) {
        // a full export always lists its open-case member, even when it holds no row
        if scope == "full" {
            push_error(
                errors,
                "open_cases",
                Some(OPEN_CASES_FILE),
                "a full export (open_case_scope \"full\") must list open_cases.jsonl",
            );
        }
        return;
    }
    if scope != "full" {
        push_error(
            errors,
            "open_cases",
            Some(OPEN_CASES_FILE),
            "an analysis export carries no open cases; only a full export (open_case_scope \"full\") lists open_cases.jsonl",
        );
        return;
    }
    let Some(bytes) = file_bytes.get(OPEN_CASES_FILE) else {
        return;
    };
    for (line, text) in split_nonempty_lines(bytes) {
        match serde_json::from_str::<Value>(text) {
            Ok(Value::Object(row)) => {
                for refusal in open_case_row_refusals(&row) {
                    push_error(
                        errors,
                        "open_cases",
                        Some(OPEN_CASES_FILE),
                        format!("line {line} {refusal}"),
                    );
                }
            }
            _ => push_error(
                errors,
                "open_cases",
                Some(OPEN_CASES_FILE),
                format!("line {line} is not a JSON object"),
            ),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_open_case_screen_reads_the_shared_fixture_as_convex_reads_it() {
        let fixture: Value = serde_json::from_str(include_str!(
            "../../../schemas/fixtures/open-case-screen.v2.json"
        ))
        .expect("the shared fixture is JSON");
        assert_eq!(fixture["version"], OPEN_CASE_SCREEN_VERSION);
        for row in fixture["rows"].as_array().expect("rows") {
            let label = row["label"].as_str().expect("label");
            let input = row["input"].as_object().expect("input");
            let policy = OpenCaseVenuePolicy::from_value(row.get("policy"));
            let (public, codes, area_only) = open_case_screen_with(input, policy);
            assert_eq!(public, row["outcome"] == "public", "{label}");
            if let Some(expected) = row.get("area_only").and_then(Value::as_bool) {
                assert_eq!(area_only, expected, "{label}");
            }
            let expected: Vec<&str> = row["codes"]
                .as_array()
                .expect("codes")
                .iter()
                .map(|c| c.as_str().expect("code"))
                .collect();
            assert_eq!(codes, expected, "{label}");
        }
    }

    #[test]
    fn the_open_case_screen_reads_the_kit_sentinels_as_convex_reads_them() {
        let fixture: Value = serde_json::from_str(include_str!(
            "../../../tools/portal-kit/fixture/open-cases/sentinels.json"
        ))
        .expect("the sentinel table is JSON");
        let sentinels = fixture["sentinels"].as_array().expect("sentinels");
        assert!(!sentinels.is_empty());
        for sentinel in sentinels {
            let id = sentinel["id"].as_str().expect("id");
            let record = sentinel["record"].as_object().expect("record");
            let (public, codes) = open_case_screen(record);
            assert_eq!(public, sentinel["expect"]["outcome"] == "public", "{id}");
            let expected: Vec<&str> = sentinel["expect"]["codes"]
                .as_array()
                .expect("codes")
                .iter()
                .map(|c| c.as_str().expect("code"))
                .collect();
            assert_eq!(codes, expected, "{id}");
        }
    }

    #[test]
    fn the_open_case_screen_fails_closed() {
        assert!(!open_case_screen(&Map::new()).0);
        let wrong_type = json!({"name": "Synthetic Church", "tradition": "christian", "country_code": "NZ", "location_precision": "exact", "venue_type": "worship_building", "sensitivity_queue": 7});
        assert!(!open_case_screen(wrong_type.as_object().unwrap()).0);
    }

    #[test]
    fn an_open_case_row_is_refused_outside_its_contract() {
        let good = json!({"case_id": "oc-1", "state": "open_case", "screen_version": OPEN_CASE_SCREEN_VERSION, "origin": "lead", "name": "Synthetic Fellowship", "area_label": "Kahurangi Valley", "tradition": "christian", "country_code": "NZ", "location_precision": "area", "centre": {"lat": -41.0, "lon": 174.0}, "radius_m": 1500, "venue_type": "worship_building", "source_withholds": false, "sensitivity_queue": "none", "worship_prohibited": false, "community_requests": [], "reasons": ["location_coarse"], "credit": {"kind": "source", "key": "synthetic", "label": "a synthetic test source"}, "status": "unverified", "opened": "2026-12-08"});
        assert!(open_case_row_refusals(good.as_object().unwrap()).is_empty());
        let mut home = good.as_object().unwrap().clone();
        home.insert(
            "name".into(),
            json!("Tane family home church, 23 Rimu Road"),
        );
        home.insert("nominator_key".into(), json!("x"));
        home.insert("state".into(), json!("open"));
        assert_eq!(open_case_row_refusals(&home).len(), 3);
    }

    fn open_case_row_with(changes: Value) -> Map<String, Value> {
        let mut row = json!({"case_id": "oc-1", "state": "open_case", "screen_version": OPEN_CASE_SCREEN_VERSION, "origin": "lead", "name": "Synthetic Fellowship", "area_label": "Kahurangi Valley", "tradition": "christian", "country_code": "NZ", "location_precision": "area", "centre": {"lat": -41.0, "lon": 174.0}, "radius_m": 1500, "venue_type": "worship_building", "source_withholds": false, "sensitivity_queue": "none", "worship_prohibited": false, "community_requests": [], "reasons": ["location_coarse"], "credit": {"kind": "source", "key": "synthetic", "label": "a synthetic test source"}, "status": "unverified", "opened": "2026-12-08"}).as_object().unwrap().clone();
        for (k, v) in changes.as_object().unwrap() {
            row.insert(k.clone(), v.clone());
        }
        row
    }

    #[test]
    fn the_worship_names_read_as_typescript_reads_them() {
        let fixture: Value = serde_json::from_str(include_str!(
            "../../../tools/portal-kit/fixture/open-cases/sentinels.json"
        ))
        .expect("the sentinel table is JSON");
        let names = &fixture["worship_names"];
        let screen = |name: &str| {
            let row = json!({"name": name, "tradition": "christian", "country_code": "NZ", "location_precision": "area", "venue_type": "worship_building", "source_withholds": false, "sensitivity_queue": "none", "worship_prohibited": false});
            open_case_screen_with(row.as_object().unwrap(), OpenCaseVenuePolicy::Hold).1
        };
        let pass = names["pass"].as_array().expect("pass");
        let held = names["held"].as_array().expect("held");
        assert!(pass.len() + held.len() >= 30);
        for name in pass {
            let name = name.as_str().unwrap();
            assert!(screen(name).is_empty(), "{name}: {:?}", screen(name));
        }
        for name in held {
            let name = name.as_str().unwrap();
            assert!(screen(name).contains(&"private_home"), "{name}");
        }
    }

    #[test]
    fn an_open_case_row_carries_a_listed_status_and_a_historic_case_is_an_area() {
        assert!(open_case_row_refusals(&open_case_row_with(json!({}))).is_empty());
        assert!(
            open_case_row_refusals(&open_case_row_with(json!({"status": "historic"}))).is_empty()
        );
        assert!(
            open_case_row_refusals(&open_case_row_with(json!({"status": "uncertain"}))).is_empty()
        );
        let street = open_case_row_with(
            json!({"status": "historic", "location_precision": "street", "radius_m": 400}),
        );
        assert!(
            open_case_row_refusals(&street)
                .iter()
                .any(|r| r.contains("historic but not at area precision"))
        );
        let exact = open_case_row_with(
            json!({"status": "historic", "location_precision": "exact", "radius_m": 0}),
        );
        assert!(
            open_case_row_refusals(&exact)
                .iter()
                .any(|r| r.contains("historic but not at area precision"))
        );
        for bad in [json!("possible"), Value::Null, json!(3)] {
            let row = open_case_row_with(json!({ "status": bad }));
            assert!(
                open_case_row_refusals(&row)
                    .iter()
                    .any(|r| r.contains("a status other than"))
            );
        }
        let mut missing = open_case_row_with(json!({}));
        missing.remove("status");
        assert!(
            open_case_row_refusals(&missing)
                .iter()
                .any(|r| r.contains("lacks the field status"))
        );
    }

    #[test]
    fn an_open_case_row_must_carry_clear_withholding_fields() {
        for (field, value) in [
            ("source_withholds", json!(true)),
            ("source_withholds", Value::Null),
            ("worship_prohibited", json!(true)),
            ("sensitivity_queue", json!("private")),
            ("sensitivity_queue", Value::Null),
            ("venue_type", json!("home")),
        ] {
            let row = open_case_row_with(json!({ field: value }));
            assert!(!open_case_row_refusals(&row).is_empty(), "{field}");
        }
        let mut missing = open_case_row_with(json!({}));
        missing.remove("source_withholds");
        assert!(!open_case_row_refusals(&missing).is_empty());
    }

    #[test]
    fn an_open_case_row_holds_its_community_requests() {
        let masked = open_case_row_with(json!({"name": null, "community_requests": ["mask"]}));
        assert!(
            open_case_row_refusals(&masked).is_empty(),
            "{:?}",
            open_case_row_refusals(&masked)
        );
        let unmasked = open_case_row_with(json!({"community_requests": ["mask"]}));
        assert!(
            !open_case_row_refusals(&unmasked).is_empty(),
            "a masked case names itself"
        );
        let null_name = open_case_row_with(json!({"name": null}));
        assert!(
            !open_case_row_refusals(&null_name).is_empty(),
            "name null without a mask"
        );
        let jitter =
            open_case_row_with(json!({"community_requests": ["jitter"], "radius_m": 5000}));
        assert!(
            open_case_row_refusals(&jitter).is_empty(),
            "{:?}",
            open_case_row_refusals(&jitter)
        );
        let tight = open_case_row_with(json!({"community_requests": ["jitter"], "radius_m": 400}));
        assert!(
            !open_case_row_refusals(&tight).is_empty(),
            "a jittered case drawn tight"
        );
        let removed = open_case_row_with(json!({"community_requests": ["remove"]}));
        assert!(
            !open_case_row_refusals(&removed).is_empty(),
            "a removed case exported"
        );
        let unknown = open_case_row_with(
            json!({"venue_type": "unknown", "radius_m": 5000, "reasons": ["location_coarse", "venue_unknown"]}),
        );
        assert!(
            open_case_row_refusals(&unknown).is_empty(),
            "{:?}",
            open_case_row_refusals(&unknown)
        );
        let unknown_point = open_case_row_with(
            json!({"venue_type": "unknown", "location_precision": "exact", "radius_m": 0, "reasons": ["venue_unknown"]}),
        );
        assert!(
            !open_case_row_refusals(&unknown_point).is_empty(),
            "an unknown venue as a point"
        );
    }

    #[test]
    fn an_open_case_row_credit_comes_from_the_table() {
        let url = "https://social.example/u/synthetic-person";
        for credit in [
            json!({"kind": "source", "key": "synthetic", "label": url}),
            json!({"kind": "source", "key": url, "label": "a synthetic test source"}),
            json!({"kind": "source", "label": "a synthetic test source"}),
            json!({"kind": "contributor", "key": null, "label": url}),
            json!({"kind": "anonymous", "key": null, "label": "x"}),
            json!({"kind": "source", "key": "synthetic", "label": "a synthetic test source", "url": url}),
            json!(url),
        ] {
            let row = open_case_row_with(json!({ "credit": credit }));
            assert!(!open_case_row_refusals(&row).is_empty(), "{credit}");
        }
        for credit in [
            json!({"kind": "contributor", "key": null, "label": "a contributor"}),
            json!({"kind": "anonymous", "key": null, "label": null}),
        ] {
            let row = open_case_row_with(json!({ "credit": credit }));
            assert!(open_case_row_refusals(&row).is_empty(), "{credit}");
        }
    }

    #[test]
    fn pow_cli_accepts_every_row_convex_exports_for_the_shared_records() {
        let shared: Value = serde_json::from_str(include_str!(
            "../../../schemas/fixtures/open-case-export-rows.v2.json"
        ))
        .expect("the shared export rows are JSON");
        let rows = shared["rows"].as_array().expect("rows");
        // six of the seven records export; a historic case stored at street precision does not
        assert_eq!(rows.len(), 6);
        assert!(rows.iter().any(|r| r["status"] == "historic"));
        let mut bytes = Vec::new();
        for row in rows {
            let refusals = open_case_row_refusals(row.as_object().expect("row"));
            assert!(refusals.is_empty(), "{}: {refusals:?}", row["case_id"]);
            bytes.extend(format!("{row}\n").into_bytes());
        }
        let listed: BTreeSet<String> = [OPEN_CASES_FILE.to_owned()].into_iter().collect();
        let files: BTreeMap<String, Vec<u8>> =
            [(OPEN_CASES_FILE.to_owned(), bytes)].into_iter().collect();
        let mut errors = Vec::new();
        verify_open_cases(
            json!({"open_case_scope": "full"}).as_object().unwrap(),
            &listed,
            &files,
            &mut errors,
        );
        assert!(errors.is_empty());
    }

    #[test]
    fn the_open_case_screen_reads_text_after_nfkc() {
        let row = json!({"name": "Ｓｅｃｒｅｔ Synthetic Chapel", "tradition": "christian", "country_code": "NZ", "location_precision": "area", "venue_type": "worship_building", "source_withholds": false, "sensitivity_queue": "none", "worship_prohibited": false});
        assert_eq!(
            open_case_screen(row.as_object().unwrap()).1,
            vec!["sensitivity_private"]
        );
    }

    #[test]
    fn an_analysis_export_carries_no_open_cases() {
        let listed: BTreeSet<String> = [OPEN_CASES_FILE.to_owned()].into_iter().collect();
        let row = json!({"case_id": "oc-1", "state": "open_case", "screen_version": OPEN_CASE_SCREEN_VERSION, "origin": "nomination", "name": "Synthetic Fellowship", "area_label": null, "tradition": "christian", "country_code": "NZ", "location_precision": "exact", "centre": {"lat": -41.0, "lon": 174.0}, "radius_m": 0, "venue_type": "worship_building", "source_withholds": false, "sensitivity_queue": "none", "worship_prohibited": false, "community_requests": [], "reasons": [], "credit": {"kind": "anonymous", "key": null, "label": null}, "status": "unverified", "opened": "2026-12-08"});
        let bytes: BTreeMap<String, Vec<u8>> =
            [(OPEN_CASES_FILE.to_owned(), format!("{row}\n").into_bytes())]
                .into_iter()
                .collect();
        let mut errors = Vec::new();
        verify_open_cases(&Map::new(), &listed, &bytes, &mut errors);
        assert_eq!(
            errors.len(),
            1,
            "an analysis export (the default scope) is refused"
        );
        let full = json!({"open_case_scope": "full"});
        let mut errors = Vec::new();
        verify_open_cases(full.as_object().unwrap(), &listed, &bytes, &mut errors);
        assert!(
            errors.is_empty(),
            "{:?}",
            errors.iter().map(|e| e.message.clone()).collect::<Vec<_>>()
        );
        // a full manifest that leaves the member out is refused; an analysis
        // manifest without it is the ordinary case
        let none: BTreeSet<String> = BTreeSet::new();
        let mut errors = Vec::new();
        verify_open_cases(
            full.as_object().unwrap(),
            &none,
            &BTreeMap::new(),
            &mut errors,
        );
        assert!(
            errors
                .iter()
                .any(|e| e.message.contains("must list open_cases.jsonl"))
        );
        let mut errors = Vec::new();
        verify_open_cases(&Map::new(), &none, &BTreeMap::new(), &mut errors);
        assert!(errors.is_empty());
    }

    /// A unique, cleaned-up temp directory per test, so parallel `cargo
    /// test` runs never collide.
    fn unique_temp_dir(label: &str) -> std::path::PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("system time")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("pow-export-verify-test-{label}-{nanos}"));
        fs::create_dir_all(&dir).expect("create temp bundle directory");
        dir
    }

    /// The in-memory rows a minimal bundle is built from.
    struct BundleRows {
        tasks: Vec<Value>,
        review_decisions: Vec<Value>,
        task_acceptances: Vec<Value>,
        evidence_drafts: Vec<Value>,
        evidence_versions: Vec<Value>,
        review_snapshots: Vec<Value>,
    }

    fn signed_envelope(mut envelope: Map<String, Value>) -> Value {
        envelope.remove("object_hash");
        let hash = canonical::object_hash(&Value::Object(envelope.clone())).expect("hash envelope");
        envelope.insert("object_hash".to_owned(), Value::String(hash));
        Value::Object(envelope)
    }

    fn evidence_version_envelope(logical_id: &str) -> Value {
        signed_envelope(
            json!({
                "hash_contract": canonical::HASH_CONTRACT,
                "object_type": "evidence_version",
                "schema_version": "evidence-version.v1",
                "logical_id": logical_id,
                "parent_object_hashes": [],
                "created_by": "actor:test-user",
                "recorded_at": "2026-09-11T04:30:00.000Z",
                "payload": { "occupancies": [] }
            })
            .as_object()
            .expect("object")
            .clone(),
        )
    }

    /// Wrap an envelope the way the stored Convex `evidence_versions`
    /// document does: `object_hash` copied to the row, and the envelope
    /// itself serialised into the `envelope_json` string member.
    fn evidence_version_row(envelope: &Value) -> Value {
        let object_hash = envelope
            .get("object_hash")
            .and_then(Value::as_str)
            .expect("object_hash")
            .to_owned();
        let envelope_json = serde_json::to_string(envelope).expect("serialise envelope");
        json!({
            "_id": "evidence_versions_test",
            "_creationTime": 1,
            "object_hash": object_hash,
            "hash_contract": canonical::HASH_CONTRACT,
            "object_type": "evidence_version",
            "schema_version": "evidence-version.v1",
            "created_by": "users_1",
            "recorded_at": 1,
            "envelope_json": envelope_json,
        })
    }

    /// A self-consistent set of rows: one task, one accepted decision, one
    /// accepted acceptance, one accepted draft pinned to one evidence
    /// version, and the snapshot the decision names.
    fn valid_rows() -> BundleRows {
        let envelope = evidence_version_envelope("evidence:test-task-1:1");
        let object_hash = envelope
            .get("object_hash")
            .and_then(Value::as_str)
            .expect("object_hash")
            .to_owned();
        BundleRows {
            tasks: vec![json!({"task_id": "task-1", "status": "pi_accepted"})],
            review_decisions: vec![json!({
                "review_decision_id": "decision-1",
                "task_id": "task-1",
                "evidence_draft_id": "draft-1",
                "decision_status": "accepted_for_export",
                "evidence_version_hash": object_hash,
                "review_snapshot_hash": "snapshot-hash-1",
            })],
            task_acceptances: vec![json!({
                "acceptance_id": "acceptance-1",
                "task_id": "task-1",
                "review_decision_id": "decision-1",
                "outcome": "accepted",
                "created_at": 1,
            })],
            evidence_drafts: vec![json!({
                "evidence_draft_id": "draft-1",
                "task_id": "task-1",
                "draft_status": "accepted_for_export",
                "evidence_version_hash": object_hash,
            })],
            evidence_versions: vec![evidence_version_row(&envelope)],
            review_snapshots: vec![json!({
                "snapshot_hash": "snapshot-hash-1",
                "snapshot_json": "{}",
            })],
        }
    }

    fn jsonl_bytes(rows: &[Value]) -> Vec<u8> {
        let mut text = String::new();
        for row in rows {
            text.push_str(&serde_json::to_string(row).expect("serialise row"));
            text.push('\n');
        }
        text.into_bytes()
    }

    // every member of a v1 bundle, sorted; the files a test's rows do not
    // fill are empty
    const DEFAULT_ORDER: [&str; 15] = V1_CONTENT_FILES;

    fn file_bytes_for(rows: &BundleRows, filename: &str) -> Vec<u8> {
        match filename {
            "tasks.jsonl" => jsonl_bytes(&rows.tasks),
            "review_decisions.jsonl" => jsonl_bytes(&rows.review_decisions),
            "task_acceptances.jsonl" => jsonl_bytes(&rows.task_acceptances),
            "evidence_drafts.jsonl" => jsonl_bytes(&rows.evidence_drafts),
            "evidence_versions.jsonl" => jsonl_bytes(&rows.evidence_versions),
            "review_snapshots.jsonl" => jsonl_bytes(&rows.review_snapshots),
            other if V1_CONTENT_FILES.contains(&other) => Vec::new(),
            other => panic!("unknown test bundle file {other}"),
        }
    }

    /// `files[]` entries and matching on-disk bytes, in `order`, computed
    /// with the crate's own sha256 and line-count helpers.
    fn default_files_field_and_disk(
        rows: &BundleRows,
        order: &[&str],
    ) -> (Vec<Value>, BTreeMap<String, Vec<u8>>) {
        let mut files_field = Vec::new();
        let mut disk = BTreeMap::new();
        for filename in order {
            let bytes = file_bytes_for(rows, filename);
            let sha256 = sha256_hex(&bytes);
            files_field.push(json!({
                "filename": filename,
                "content_type": "application/x-ndjson",
                "record_count": split_nonempty_lines(&bytes).len(),
                "sha256": sha256,
                "byte_length": bytes.len(),
            }));
            disk.insert((*filename).to_owned(), bytes);
        }
        (files_field, disk)
    }

    /// Every manifest field except `manifest_hash`, built from `rows`
    /// (the `included_*` arrays and hash sets) and the given `files_field`.
    fn manifest_fields(rows: &BundleRows, files_field: Vec<Value>) -> Map<String, Value> {
        let mut included_task_ids: Vec<String> = string_field_set(
            &rows
                .tasks
                .iter()
                .map(|v| v.as_object().expect("object").clone())
                .collect::<Vec<_>>(),
            "task_id",
        )
        .into_iter()
        .collect();
        included_task_ids.sort();
        let mut included_review_decision_ids: Vec<String> = string_field_set(
            &rows
                .review_decisions
                .iter()
                .map(|v| v.as_object().expect("object").clone())
                .collect::<Vec<_>>(),
            "review_decision_id",
        )
        .into_iter()
        .collect();
        included_review_decision_ids.sort();
        let mut included_acceptance_ids: Vec<String> = string_field_set(
            &rows
                .task_acceptances
                .iter()
                .map(|v| v.as_object().expect("object").clone())
                .collect::<Vec<_>>(),
            "acceptance_id",
        )
        .into_iter()
        .collect();
        included_acceptance_ids.sort();
        let mut evidence_version_hashes: Vec<String> = rows
            .evidence_versions
            .iter()
            .filter_map(|v| v.get("object_hash").and_then(Value::as_str))
            .map(str::to_owned)
            .collect();
        evidence_version_hashes.sort();
        evidence_version_hashes.dedup();
        let mut review_snapshot_hashes: Vec<String> = rows
            .review_snapshots
            .iter()
            .filter_map(|v| v.get("snapshot_hash").and_then(Value::as_str))
            .map(str::to_owned)
            .collect();
        review_snapshot_hashes.sort();
        review_snapshot_hashes.dedup();

        let mut fields = Map::new();
        fields.insert("bundle_contract".to_owned(), json!(BUNDLE_CONTRACT));
        fields.insert("hash_contract".to_owned(), json!(canonical::HASH_CONTRACT));
        fields.insert("export_batch_id".to_owned(), json!("test-export-batch-1"));
        fields.insert("country_code".to_owned(), json!("NZ"));
        fields.insert("schema_version".to_owned(), json!("convex-task-layer.v0.1"));
        fields.insert("export_format".to_owned(), json!("bundle"));
        fields.insert("created_at".to_owned(), json!(1_789_000_000_000i64));
        fields.insert("frozen_at".to_owned(), json!(1_789_000_060_000i64));
        fields.insert("included_task_ids".to_owned(), json!(included_task_ids));
        fields.insert(
            "included_review_decision_ids".to_owned(),
            json!(included_review_decision_ids),
        );
        fields.insert(
            "included_acceptance_ids".to_owned(),
            json!(included_acceptance_ids),
        );
        fields.insert("included_task_count".to_owned(), json!(rows.tasks.len()));
        fields.insert(
            "included_evidence_count".to_owned(),
            json!(rows.evidence_drafts.len()),
        );
        fields.insert("included_historical_claim_count".to_owned(), json!(0));
        fields.insert(
            "included_review_decision_count".to_owned(),
            json!(rows.review_decisions.len()),
        );
        fields.insert(
            "evidence_version_hashes".to_owned(),
            json!(evidence_version_hashes),
        );
        fields.insert(
            "review_snapshot_hashes".to_owned(),
            json!(review_snapshot_hashes),
        );
        fields.insert("files".to_owned(), Value::Array(files_field));
        fields
    }

    fn seal_manifest(mut fields: Map<String, Value>) -> Value {
        fields.remove("manifest_hash");
        let hash = canonical::object_hash(&Value::Object(fields.clone())).expect("hash manifest");
        fields.insert("manifest_hash".to_owned(), json!(hash));
        Value::Object(fields)
    }

    fn build_bundle(rows: &BundleRows) -> (Value, BTreeMap<String, Vec<u8>>) {
        let (files_field, disk) = default_files_field_and_disk(rows, &DEFAULT_ORDER);
        let fields = manifest_fields(rows, files_field);
        (seal_manifest(fields), disk)
    }

    fn write_bundle(dir: &Path, manifest: &Value, disk: &BTreeMap<String, Vec<u8>>) {
        for (filename, bytes) in disk {
            fs::write(dir.join(filename), bytes).expect("write bundle file");
        }
        let manifest_text =
            serde_json::to_string_pretty(manifest).expect("serialise manifest") + "\n";
        fs::write(dir.join("export_manifest.json"), manifest_text).expect("write manifest");
    }

    /// A bundle of released place changes only: every v1 member empty, and
    /// place_changes.jsonl holding `changes`.
    fn place_change_bundle(dir: &Path, changes: &[Value], serials: &[i64]) {
        let rows = BundleRows {
            tasks: vec![],
            review_decisions: vec![],
            task_acceptances: vec![],
            evidence_drafts: vec![],
            evidence_versions: vec![],
            review_snapshots: vec![],
        };
        let (mut files_field, mut disk) = default_files_field_and_disk(&rows, &DEFAULT_ORDER);
        let bytes = jsonl_bytes(changes);
        files_field.push(json!({
            "filename": PLACE_CHANGES_FILE,
            "content_type": "application/x-ndjson",
            "record_count": split_nonempty_lines(&bytes).len(),
            "sha256": sha256_hex(&bytes),
            "byte_length": bytes.len(),
        }));
        files_field.sort_by(|a, b| a["filename"].as_str().cmp(&b["filename"].as_str()));
        disk.insert(PLACE_CHANGES_FILE.to_owned(), bytes);
        let mut fields = manifest_fields(&rows, files_field);
        fields.insert("included_place_change_serials".to_owned(), json!(serials));
        write_bundle(dir, &seal_manifest(fields), &disk);
    }

    fn released_change(serial: i64) -> Value {
        json!({
            "change_serial": serial,
            "state": "released",
            "lane": 1,
            "checklist": [{"check": "C1", "result": "pass"}, {"check": "C2", "result": "pass"}],
            "decision": {"outcome": "accepted"},
            "release": {"place_version": format!("v{serial}")},
            "events": [{"kind": "opened"}, {"kind": "accepted"}, {"kind": "released"}],
        })
    }

    #[test]
    fn a_bundle_of_released_place_changes_verifies() {
        let dir = unique_temp_dir("place-changes");
        place_change_bundle(&dir, &[released_change(10001)], &[10001]);
        let report = verify_bundle(&dir).expect("verify");
        assert!(
            report.valid,
            "expected valid, got errors: {:?}",
            report.errors
        );
    }

    #[test]
    fn an_overridden_failed_check_is_released_but_not_an_overridden_c8() {
        let dir = unique_temp_dir("place-changes-override");
        let mut overridden = released_change(10003);
        overridden["lane"] = json!(2);
        overridden["checklist"] = json!([{"check": "C1", "result": "fail", "overridden": true}]);
        place_change_bundle(&dir, &[overridden], &[10003]);
        let report = verify_bundle(&dir).expect("verify");
        assert!(
            report.valid,
            "expected valid, got errors: {:?}",
            report.errors
        );

        let dir = unique_temp_dir("place-changes-override-c8");
        let mut restricted = released_change(10004);
        restricted["checklist"] = json!([{"check": "C8", "result": "fail", "overridden": true}]);
        place_change_bundle(&dir, &[restricted], &[10004]);
        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(format!("{:?}", report.errors).contains("failed check"));
    }

    #[test]
    fn a_lane_three_change_verifies_only_alone_and_generalised() {
        let mut restricted = released_change(10005);
        restricted["lane"] = json!(3);
        let dir = unique_temp_dir("place-changes-lane3-exact");
        place_change_bundle(&dir, &[restricted.clone()], &[10005]);
        assert!(!verify_bundle(&dir).expect("verify").valid);

        restricted["location_precision"] = json!("about 1 km (0.01 degree)");
        restricted["location"] = json!({"lat": -41.29, "lon": 174.78});
        let dir = unique_temp_dir("place-changes-lane3-alone");
        place_change_bundle(&dir, &[restricted.clone()], &[10005]);
        let report = verify_bundle(&dir).expect("verify");
        assert!(
            report.valid,
            "expected valid, got errors: {:?}",
            report.errors
        );

        let dir = unique_temp_dir("place-changes-lane3-batch");
        place_change_bundle(&dir, &[released_change(10001), restricted], &[10001, 10005]);
        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(format!("{:?}", report.errors).contains("lane 3"));
    }

    #[test]
    fn a_lane_three_location_must_be_rounded_to_its_stated_precision() {
        let cases = [
            (
                "about 1 km (0.01 degree)",
                json!({"lat": -41.2865, "lon": 174.78}),
                false,
            ),
            (
                "about 1 km (0.01 degree)",
                json!({"lat": -41.29, "lon": 174.7762}),
                false,
            ),
            (
                "about 10 km (0.1 degree)",
                json!({"lat": -41.29, "lon": 174.8}),
                false,
            ),
            (
                "about 10 km (0.1 degree)",
                json!({"lat": -41.3, "lon": 174.8}),
                true,
            ),
            (
                "about 1 km (0.01 degree)",
                json!({"lat": -41.29, "lon": 174.8}),
                true,
            ),
            ("1 km", json!({"lat": -41.29, "lon": 174.78}), false),
            ("about 1 km (0.01 degree)", Value::Null, false),
        ];
        for (i, (precision, location, valid)) in cases.into_iter().enumerate() {
            let mut row = released_change(10005);
            row["lane"] = json!(3);
            row["location_precision"] = json!(precision);
            row["location"] = location;
            let dir = unique_temp_dir(&format!("place-changes-lane3-precision-{i}"));
            place_change_bundle(&dir, &[row], &[10005]);
            let report = verify_bundle(&dir).expect("verify");
            assert_eq!(report.valid, valid, "case {i}: {:?}", report.errors);
        }
    }

    #[test]
    fn a_release_records_its_generalised_location_rounded() {
        for (i, (location, valid)) in [
            (json!({"lat": -41.2865, "lon": 174.7762}), false),
            (json!({"lat": -41.29, "lon": 174.7762}), false),
            (json!({"lat": -41.29, "lon": 174.78}), true),
        ]
        .into_iter()
        .enumerate()
        {
            let mut row = public_row(10009, 3);
            row["release"]["generalised"] =
                json!({"precision": "about 1 km (0.01 degree)", "location": location});
            let dir = unique_temp_dir(&format!("place-changes-release-generalised-{i}"));
            place_change_bundle(&dir, &[row], &[10009]);
            let report = verify_bundle(&dir).expect("verify");
            assert_eq!(report.valid, valid, "case {i}: {:?}", report.errors);
        }
    }

    #[test]
    fn the_shared_contact_vectors_read_as_convex_reads_them() {
        let fixture: Value = serde_json::from_str(include_str!(
            "../../../schemas/fixtures/source-claim-contact.v1.json"
        ))
        .expect("the shared fixture is JSON");
        for vector in fixture["vectors"].as_array().expect("vectors") {
            let text = vector["text"].as_str().expect("text");
            let contact = vector["contact"].as_bool().expect("contact");
            assert_eq!(reads_as_personal_detail(text), contact, "{text}");
        }
    }

    #[test]
    fn a_source_claim_holding_a_contact_detail_is_refused() {
        for (i, attribution) in [
            "warden@example.org",
            "Parish office, phone 021 555 0199",
            "office (at) example dot org",
            "warden\u{FF20}example.org",
        ]
        .into_iter()
        .enumerate()
        {
            let mut row = public_row(10008, 1);
            row["source_claim"]["attribution"] = json!(attribution);
            let refusal = refusal_of(row, 10008, &format!("claim-contact-{i}")).expect("refused");
            assert!(refusal.contains("source_claim.attribution"), "{refusal}");
        }
        assert!(refusal_of(public_row(10008, 1), 10008, "claim-clean").is_none());
    }

    /// A row as convex/lib/placeChangePublic.ts writes it, in the given lane.
    fn public_row(serial: i64, lane: i64) -> Value {
        let mut row = released_change(serial);
        row["lane"] = json!(lane);
        if lane == 3 {
            row["location_precision"] = json!("about 1 km (0.01 degree)");
            row["location"] = json!({"lat": -41.29, "lon": 174.78});
            row["place_label"] = Value::Null;
        } else {
            row["place_label"] = json!("St Synthetic's Church");
        }
        row["place_key"] = json!("osm:n1");
        row["author"] = json!("contributor-aaaaaa");
        row["proposal"] = json!([
            {"facet": "tradition", "value": "christian"},
            {"facet": "denomination", "value": "christian.anglican"},
            {"facet": "period", "value": "1890/"}
        ]);
        row["source_claim"] = json!({"record_ref": "src:r1", "release": "2026-12", "licence": "CC BY 4.0", "attribution": "Synthetic"});
        row["checklist"] = json!([{"check": "C1", "result": "pass"}, {"check": "C2", "result": "fail", "overridden": true}]);
        row
    }

    fn refusal_of(row: Value, serial: i64, name: &str) -> Option<String> {
        let dir = unique_temp_dir(&format!("place-changes-typed-{name}"));
        place_change_bundle(&dir, &[row], &[serial]);
        let report = verify_bundle(&dir).expect("verify");
        (!report.valid).then(|| format!("{:?}", report.errors))
    }

    #[test]
    fn a_published_row_verifies_in_each_lane() {
        for lane in [1, 2, 3] {
            let mut row = public_row(10006, lane);
            if lane != 3 {
                row["proposal"][0]["evidence"] = json!([
                    "https://www.openstreetmap.org/node/1234567890",
                    "https://example.org/news/2019/05/12/church-opens"
                ]);
                row["proposal"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!({"facet": "name", "value": "St Synthetic's"}));
            }
            // a value outside its vocabulary is published as its hash only
            row["proposal"]
                .as_array_mut()
                .unwrap()
                .push(json!({"facet": "denomination", "value_hash": "ab12"}));
            assert_eq!(
                refusal_of(row, 10006, &format!("clean-{lane}")),
                None,
                "lane {lane}"
            );
        }
    }

    #[test]
    fn a_row_carrying_typed_text_is_refused_in_any_lane() {
        type Tamper = fn(&mut Value);
        let cases: [(&str, Tamper, &str); 12] = [
            (
                "reason",
                |r| r["proposal"][0]["reason"] = json!("ring a@example.org"),
                "proposal[].reason",
            ),
            (
                "basis",
                |r| r["basis"] = json!("phone +64 21 555 0199"),
                "basis",
            ),
            ("null-basis", |r| r["basis"] = Value::Null, "basis"),
            (
                "was",
                |r| r["proposal"][0]["was"] = json!("old value"),
                "proposal[].was",
            ),
            (
                "verbatim",
                |r| r["source_claim"]["verbatim"] = json!({"contact": "(03) 477 1234"}),
                "source_claim.verbatim",
            ),
            (
                "note",
                |r| {
                    r["checklist"][0]["note"] =
                        json!("\"Anglican, vicar 0215550199\" is not in the list")
                },
                "checklist[].note",
            ),
            (
                "override",
                |r| {
                    r["checklist"][1]["override"] =
                        json!({"reason": "confirmed by phone 0215550199"})
                },
                "checklist[].override",
            ),
            (
                "model",
                |r| r["checklist"][1]["model"] = json!({"note": "the warden at example dot org"}),
                "checklist[].model",
            ),
            (
                "decision-note",
                |r| r["decision"]["note"] = json!("rang the vicar"),
                "decision.note",
            ),
            (
                "release-note",
                |r| r["release"]["note"] = json!("batch note"),
                "release.note",
            ),
            (
                "typed-denomination",
                |r| r["proposal"][1]["value"] = json!("Anglican, vicar 0215550199"),
                "outside its vocabulary",
            ),
            (
                "typed-tradition",
                |r| r["proposal"][0]["value"] = json!("christian (call 021 555 019)"),
                "outside its vocabulary",
            ),
        ];
        for lane in [1, 3] {
            for (name, tamper, words) in cases {
                let mut row = public_row(10006, lane);
                tamper(&mut row);
                let refused = refusal_of(row, 10006, &format!("{name}-{lane}"));
                let text =
                    refused.unwrap_or_else(|| panic!("{name} in lane {lane}: expected refusal"));
                assert!(text.contains(words), "{name} in lane {lane}: {text}");
            }
        }
    }

    #[test]
    fn a_link_with_a_personal_detail_and_a_lane_three_name_are_refused() {
        for (i, det) in [
            "warden.vr4%40example.org",
            "warden%20at%20example%20dot%20org",
            "warden%5Bat%5Dexample.org",
            "%2B64%2021%20555%200199",
            "0215550199",
            "021%205550199",
            "(04)%20499%201234",
            "021%20555%20019",
            "04%20499%201234",
            "(555)%20123-4567",
            "021.555.0199",
            "the%20vicar%20lives%20in%20the%20house%20at%2012%20Rata%20Street",
            "mailto-style@example.org",
        ]
        .iter()
        .enumerate()
        {
            let mut row = public_row(10008, 1);
            row["proposal"][0]["evidence"] =
                json!([format!("https://example.org/contact?who={det}")]);
            let text = refusal_of(row, 10008, &format!("link-{i}"))
                .unwrap_or_else(|| panic!("{det}: expected refusal"));
            assert!(text.contains("evidence link"), "{det}: {text}");
        }
        let mut row = public_row(10008, 1);
        row["proposal"][0]["evidence"] = json!(["mailto:warden@example.org"]);
        assert!(refusal_of(row, 10008, "mailto").is_some());

        let mut row = public_row(10009, 3);
        row["place_label"] = json!("Home fellowship at 14 Kowhai Street (-45.33260, 169.03500)");
        assert!(
            refusal_of(row, 10009, "lane3-label")
                .unwrap()
                .contains("place_label")
        );
        let mut row = public_row(10009, 3);
        row["proposal"]
            .as_array_mut()
            .unwrap()
            .push(json!({"facet": "name", "value": "Home fellowship at 14 Kowhai Street"}));
        assert!(
            refusal_of(row, 10009, "lane3-name")
                .unwrap()
                .contains("name")
        );
        let mut row = public_row(10009, 3);
        row["proposal"][0]["evidence"] = json!(["https://www.openstreetmap.org/?mlat=-45.332600"]);
        assert!(
            refusal_of(row, 10009, "lane3-link")
                .unwrap()
                .contains("evidence links")
        );
        let mut row = public_row(10010, 1);
        row["place_label"] = json!("Chapel, ring 0215550199");
        assert!(
            refusal_of(row, 10010, "label-phone")
                .unwrap()
                .contains("place_label")
        );
    }

    #[test]
    fn a_name_with_an_address_or_a_number_pattern_is_refused() {
        // the round-4 verifier's five forms and the fable seat's four names
        let bad = [
            "oh two one, five five five, oh one nine nine",
            "Prayer group at the Tane family's house, 23 Rimu Road, Karori",
            "https://example.org/contact/warden@example.org",
            "rang Mrs Tane at home on 021-555-0188, she lives at 23 Rimu Road",
            "Rev. J. Tane, mob. oh two seven 555 0123, 31 Rimu Rd",
            "Tane family home church, 23 Rimu Road",
            "St Mary (ring Hemi 021 5550 199)",
            "Mrs Tane's garage chapel, 5 Kowhai St",
            "Gospel Hall c/- J. Smith",
        ];
        for (i, name) in bad.iter().enumerate() {
            let mut row = public_row(10011, 1);
            row["place_label"] = json!(name);
            let text = refusal_of(row, 10011, &format!("label-{i}"))
                .unwrap_or_else(|| panic!("{name}: expected the label refused"));
            assert!(text.contains("place_label"), "{name}: {text}");
            let mut row = public_row(10011, 2);
            row["proposal"]
                .as_array_mut()
                .unwrap()
                .push(json!({"facet": "name", "value": name}));
            let text = refusal_of(row, 10011, &format!("name-{i}"))
                .unwrap_or_else(|| panic!("{name}: expected the name refused"));
            assert!(text.contains("name"), "{name}: {text}");
        }
        for name in [
            "St Mary's Anglican Church",
            "Te Hāhi o te Wairua Tapu",
            "St Paul's Cathedral 1865",
            "Three Kings Church",
            "Wesley Church, Taranaki Street",
        ] {
            assert!(!name_reads_as_address_or_number(name), "{name}");
        }
    }

    #[test]
    fn an_import_label_on_the_rules_alone_passes_the_rules_label_screen() {
        // the round-5 verifier's ten forms: refused as an import's label released
        // on the rules with no reviewer, in any script
        let bad = [
            "Bible study with Aroha Ngata",
            "Worship at the Ngata residence on Rimu Road, Karori",
            "Prayer meeting at twenty-three Rimu Road",
            "Hope Chapel \u{FF10}\u{FF12}\u{FF11} \u{FF15}\u{FF15}\u{FF15} \u{FF10}\u{FF11}\u{FF19}\u{FF19}",
            "Grace Fellowship facebook.com/hemi.tane.5",
            "Sunday worship in the Tanes' sitting room",
            "Hope Chapel, hemi dot tane at gmail dot com",
            "Masjid room \u{0660}\u{0662}\u{0661}\u{0665}\u{0665}\u{0665}\u{0660}\u{0661}\u{0669}\u{0669}",
            "Karakia at the Tane whānau whare, Rural Delivery 2 Mosgiel",
            "Cell group -45.33260 169.03500",
            "The Smiths' house church",
            "Hope Chapel RD",
        ];
        let on_rules = |name: &str, review: &str| {
            let mut row = public_row(10013, 1);
            row["author_kind"] = json!("import");
            row["review_state"] = json!(review);
            row["place_label"] = json!(name);
            row
        };
        for (i, name) in bad.iter().enumerate() {
            assert!(rules_label_refusal(name).is_some(), "{name}");
            let text = refusal_of(
                on_rules(name, "not yet reviewed"),
                10013,
                &format!("rules-{i}"),
            )
            .unwrap_or_else(|| panic!("{name}: expected the label refused on the rules"));
            assert!(
                text.contains("place_label") || text.contains("on the rules"),
                "{name}: {text}"
            );
        }
        // ordinary names of places of worship still go out on the rules
        for name in [
            "St Mary's Anglican Church",
            "Te Hāhi Ratana",
            "Hope Chapel",
            "Église Saint-Pierre",
            "Iglesia de San José",
            "Mesquita Central",
            "Saint Paul's Cathedral",
            "Kingdom Hall of Jehovah's Witnesses",
            "Friends Meeting House",
            "Te Whare Karakia o Hato Petera",
        ] {
            assert_eq!(rules_label_refusal(name), None, "{name}");
            assert!(
                refusal_of(on_rules(name, "not yet reviewed"), 10013, "rules-ok").is_none(),
                "{name}"
            );
        }
        // a reviewer confirmed it: the second screen alone applies
        assert!(
            refusal_of(
                on_rules("Bible study with Aroha Ngata", "reviewed"),
                10013,
                "rules-reviewed"
            )
            .is_none()
        );
    }

    #[test]
    fn a_row_with_a_personal_detail_is_refused_in_any_lane() {
        for (lane, result) in [(1, "flag"), (2, "flag"), (3, "flag"), (2, "fail")] {
            let mut row = released_change(10007);
            row["lane"] = json!(lane);
            row["location_precision"] = json!("about 1 km (0.01 degree)");
            row["checklist"] = json!([{"check": "C8", "result": result}]);
            let dir = unique_temp_dir(&format!("place-changes-c8-{lane}-{result}"));
            place_change_bundle(&dir, &[row], &[10007]);
            let report = verify_bundle(&dir).expect("verify");
            assert!(!report.valid);
            assert!(
                format!("{:?}", report.errors).contains("personal detail"),
                "{:?}",
                report.errors
            );
        }
    }

    #[test]
    fn an_open_or_unlisted_place_change_is_refused() {
        let dir = unique_temp_dir("place-changes-bad");
        let mut open = released_change(10002);
        open["state"] = json!("open");
        open["checklist"] = json!([{"check": "C1", "result": "fail"}]);
        place_change_bundle(&dir, &[released_change(10001), open], &[10001]);
        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        let text = format!("{:?}", report.errors);
        assert!(text.contains("not released"), "{text}");
        assert!(text.contains("failed check"), "{text}");
        assert!(text.contains("included_place_change_serials"), "{text}");
    }

    #[test]
    fn a_well_formed_bundle_verifies() {
        let dir = unique_temp_dir("valid");
        let rows = valid_rows();
        let (manifest, disk) = build_bundle(&rows);
        write_bundle(&dir, &manifest, &disk);
        let report = verify_bundle(&dir).expect("verify");
        assert!(
            report.valid,
            "expected valid, got errors: {:?}",
            report.errors
        );
        assert!(
            report
                .notes
                .iter()
                .any(|note| note.contains("not recomputed")),
            "expected the snapshot-not-recomputed note"
        );
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_tampered_byte_is_detected() {
        let dir = unique_temp_dir("tampered-byte");
        let rows = valid_rows();
        let (manifest, disk) = build_bundle(&rows);
        write_bundle(&dir, &manifest, &disk);
        let path = dir.join("tasks.jsonl");
        let mut bytes = fs::read(&path).expect("read");
        bytes[0] ^= 0xFF;
        fs::write(&path, &bytes).expect("write");

        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(
            report
                .errors
                .iter()
                .any(|error| error.file.as_deref() == Some("tasks.jsonl")
                    && error.message.contains("sha256"))
        );
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_wrong_byte_length_is_detected() {
        let dir = unique_temp_dir("wrong-length");
        let rows = valid_rows();
        let (manifest, disk) = build_bundle(&rows);
        write_bundle(&dir, &manifest, &disk);
        let path = dir.join("review_decisions.jsonl");
        let mut bytes = fs::read(&path).expect("read");
        bytes.push(b'\n');
        fs::write(&path, &bytes).expect("write");

        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(report.errors.iter().any(|error| error.file.as_deref()
            == Some("review_decisions.jsonl")
            && error.message.contains("byte_length")));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_missing_listed_file_is_detected() {
        let dir = unique_temp_dir("missing-file");
        let rows = valid_rows();
        let (manifest, disk) = build_bundle(&rows);
        write_bundle(&dir, &manifest, &disk);
        fs::remove_file(dir.join("evidence_drafts.jsonl")).expect("remove");

        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(report.errors.iter().any(|error| error.file.as_deref()
            == Some("evidence_drafts.jsonl")
            && error.message.contains("missing from the directory")));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn an_extra_unlisted_file_is_detected() {
        let dir = unique_temp_dir("extra-file");
        let rows = valid_rows();
        let (manifest, disk) = build_bundle(&rows);
        write_bundle(&dir, &manifest, &disk);
        fs::write(dir.join("stray.txt"), b"not part of the bundle").expect("write");

        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(
            report
                .errors
                .iter()
                .any(|error| error.file.as_deref() == Some("stray.txt")
                    && error.message.contains("not listed"))
        );
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn an_unsorted_files_array_is_detected() {
        let dir = unique_temp_dir("unsorted");
        let rows = valid_rows();
        let order = [
            "tasks.jsonl",
            "evidence_drafts.jsonl",
            "evidence_versions.jsonl",
            "review_decisions.jsonl",
            "review_snapshots.jsonl",
            "task_acceptances.jsonl",
        ];
        let (files_field, disk) = default_files_field_and_disk(&rows, &order);
        let fields = manifest_fields(&rows, files_field);
        let manifest = seal_manifest(fields);
        write_bundle(&dir, &manifest, &disk);

        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(
            report
                .errors
                .iter()
                .any(|error| error.check == "files" && error.message.contains("not sorted"))
        );
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_wrong_record_count_is_detected() {
        let dir = unique_temp_dir("wrong-record-count");
        let rows = valid_rows();
        let (mut files_field, disk) = default_files_field_and_disk(&rows, &DEFAULT_ORDER);
        for entry in files_field.iter_mut() {
            if entry["filename"] == "tasks.jsonl" {
                let current = entry["record_count"].as_i64().expect("record_count");
                entry["record_count"] = json!(current + 1);
            }
        }
        let fields = manifest_fields(&rows, files_field);
        let manifest = seal_manifest(fields);
        write_bundle(&dir, &manifest, &disk);

        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(
            report
                .errors
                .iter()
                .any(|error| error.check == "record_count"
                    && error.file.as_deref() == Some("tasks.jsonl"))
        );
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_membership_gap_is_detected() {
        let dir = unique_temp_dir("membership-gap");
        let mut rows = valid_rows();
        rows.evidence_drafts[0]["task_id"] = json!("task-does-not-exist");
        let (manifest, disk) = build_bundle(&rows);
        write_bundle(&dir, &manifest, &disk);

        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(report.errors.iter().any(|error| error.check == "membership"
            && error.file.as_deref() == Some("evidence_drafts.jsonl")));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_moved_pin_is_detected() {
        let dir = unique_temp_dir("moved-pin");
        let mut rows = valid_rows();
        // the draft was resubmitted after acceptance pinned an earlier version
        rows.evidence_drafts[0]["evidence_version_hash"] =
            json!(format!("sha256:{}", "b".repeat(64)));
        let (manifest, disk) = build_bundle(&rows);
        write_bundle(&dir, &manifest, &disk);

        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(
            report.errors.iter().any(
                |error| error.check == "pins" && error.message.contains("does not match draft")
            )
        );
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_missing_envelope_is_detected() {
        let dir = unique_temp_dir("missing-envelope");
        let mut rows = valid_rows();
        let fake_hash = format!("sha256:{}", "c".repeat(64));
        rows.review_decisions[0]["evidence_version_hash"] = json!(fake_hash);
        rows.evidence_drafts[0]["evidence_version_hash"] = json!(fake_hash);
        let (manifest, disk) = build_bundle(&rows);
        write_bundle(&dir, &manifest, &disk);

        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(
            report.errors.iter().any(|error| error.check == "pins"
                && error.message.contains("no envelope's object_hash"))
        );
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_row_object_hash_disagreeing_with_its_envelope_json_is_detected() {
        let dir = unique_temp_dir("envelope-row-mismatch");
        let mut rows = valid_rows();
        // the row claims a different object_hash than its wrapped envelope
        // actually verifies to; the draft and decision still pin the real
        // (envelope_json) hash, so only the row/envelope disagreement (and
        // the consequent evidence_version_hashes set mismatch) should fire.
        rows.evidence_versions[0]["object_hash"] = json!(format!("sha256:{}", "d".repeat(64)));
        let (manifest, disk) = build_bundle(&rows);
        write_bundle(&dir, &manifest, &disk);

        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(report.errors.iter().any(|error| {
            error.check == "pins"
                && error.file.as_deref() == Some("evidence_versions.jsonl")
                && error
                    .message
                    .contains("does not match its envelope_json's object_hash")
        }));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_missing_snapshot_is_detected() {
        let dir = unique_temp_dir("missing-snapshot");
        let mut rows = valid_rows();
        rows.review_decisions[0]["review_snapshot_hash"] = json!("snapshot-hash-does-not-exist");
        let (manifest, disk) = build_bundle(&rows);
        write_bundle(&dir, &manifest, &disk);

        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(report.errors.iter().any(|error| error.check == "pins"
            && error.file.as_deref() == Some("review_snapshots.jsonl")
            && error.message.contains("not present")));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_hash_set_mismatch_is_detected() {
        let dir = unique_temp_dir("hash-set-mismatch");
        let rows = valid_rows();
        let (files_field, disk) = default_files_field_and_disk(&rows, &DEFAULT_ORDER);
        let mut fields = manifest_fields(&rows, files_field);
        fields.insert("evidence_version_hashes".to_owned(), json!([]));
        let manifest = seal_manifest(fields);
        write_bundle(&dir, &manifest, &disk);

        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(report.errors.iter().any(
            |error| error.check == "pins" && error.message.contains("evidence_version_hashes")
        ));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_draft_preview_is_refused() {
        let dir = unique_temp_dir("draft-preview");
        let rows = valid_rows();
        let (files_field, disk) = default_files_field_and_disk(&rows, &DEFAULT_ORDER);
        let mut fields = manifest_fields(&rows, files_field);
        fields.remove("frozen_at");
        fields.remove("manifest_hash");
        let manifest = Value::Object(fields);
        write_bundle(&dir, &manifest, &disk);

        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(
            report
                .errors
                .iter()
                .any(|error| error.message.contains("draft preview"))
        );
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn an_accepted_decision_with_a_wrong_task_status_is_detected() {
        let dir = unique_temp_dir("wrong-task-status");
        let mut rows = valid_rows();
        rows.tasks[0]["status"] = json!("needs_review");
        let (manifest, disk) = build_bundle(&rows);
        write_bundle(&dir, &manifest, &disk);

        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(report.errors.iter().any(
            |error| error.check == "acceptance" && error.file.as_deref() == Some("tasks.jsonl")
        ));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_superseded_earlier_acceptance_does_not_block_verification() {
        // one task acquired three acceptance rows over time: an earlier
        // `accepted` one against a draft that has since been superseded, a
        // later `returned` one that sent the task back to review, and a
        // newer `accepted` one against the current, still accepted_for_export
        // draft. only the newest accepted row carries export authority, so
        // the earlier accepted row's now-superseded draft must not fail
        // verification.
        let dir = unique_temp_dir("superseded-acceptance");
        let envelope = evidence_version_envelope("evidence:test-task-1:2");
        let object_hash = envelope
            .get("object_hash")
            .and_then(Value::as_str)
            .expect("object_hash")
            .to_owned();
        let rows = BundleRows {
            tasks: vec![json!({"task_id": "task-1", "status": "pi_accepted"})],
            review_decisions: vec![
                json!({
                    "review_decision_id": "decision-old",
                    "task_id": "task-1",
                    "evidence_draft_id": "draft-old",
                    "decision_status": "accepted_for_export",
                }),
                json!({
                    "review_decision_id": "decision-new",
                    "task_id": "task-1",
                    "evidence_draft_id": "draft-new",
                    "decision_status": "accepted_for_export",
                    "evidence_version_hash": object_hash,
                    "review_snapshot_hash": "snapshot-hash-1",
                }),
            ],
            task_acceptances: vec![
                json!({
                    "acceptance_id": "acceptance-1",
                    "task_id": "task-1",
                    "review_decision_id": "decision-old",
                    "outcome": "accepted",
                    "created_at": 100,
                }),
                json!({
                    "acceptance_id": "acceptance-2",
                    "task_id": "task-1",
                    "review_decision_id": "decision-old",
                    "outcome": "returned",
                    "created_at": 200,
                }),
                json!({
                    "acceptance_id": "acceptance-3",
                    "task_id": "task-1",
                    "review_decision_id": "decision-new",
                    "outcome": "accepted",
                    "created_at": 300,
                }),
            ],
            evidence_drafts: vec![
                json!({
                    "evidence_draft_id": "draft-old",
                    "task_id": "task-1",
                    "draft_status": "superseded",
                }),
                json!({
                    "evidence_draft_id": "draft-new",
                    "task_id": "task-1",
                    "draft_status": "accepted_for_export",
                    "evidence_version_hash": object_hash,
                }),
            ],
            evidence_versions: vec![evidence_version_row(&envelope)],
            review_snapshots: vec![json!({
                "snapshot_hash": "snapshot-hash-1",
                "snapshot_json": "{}",
            })],
        };
        let (manifest, disk) = build_bundle(&rows);
        write_bundle(&dir, &manifest, &disk);

        let report = verify_bundle(&dir).expect("verify");
        assert!(
            report.valid,
            "expected valid, got errors: {:?}",
            report.errors
        );
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_task_with_no_accepted_acceptance_is_detected() {
        let dir = unique_temp_dir("no-accepted-acceptance");
        let mut rows = valid_rows();
        rows.task_acceptances[0]["outcome"] = json!("returned");
        let (manifest, disk) = build_bundle(&rows);
        write_bundle(&dir, &manifest, &disk);

        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(report.errors.iter().any(|error| error.check == "acceptance"
            && error.file.as_deref() == Some("task_acceptances.jsonl")
            && error.message.contains("has no accepted acceptance")));
        fs::remove_dir_all(&dir).ok();
    }

    /// The committed v2 fixture bundle produced by the TypeScript builder
    /// (schemas/fixtures/pow-export-bundle.v2) must verify cleanly, place
    /// files and counting unit included.
    #[test]
    fn the_committed_v2_fixture_bundle_verifies() {
        let report = verify_bundle(&v2_fixture()).expect("verify");
        assert!(
            report.valid,
            "expected the committed v2 fixture bundle to verify, got errors: {:#?}",
            report.errors
        );
    }

    /// A task accepted before the acceptance layer carries an accepted review
    /// decision and no acceptance row. The bundle in
    /// tests/fixtures/pow-export-bundle.v2-legacy-authority is what the real
    /// registry backfill and freeze serve for such a task (written by
    /// tests/fixtures/legacy_authority_bundle.mjs): the exporter takes the
    /// newest accepted decision as its authority, and so must the verifier.
    #[test]
    fn a_backfilled_and_frozen_legacy_task_with_no_acceptance_row_verifies() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/pow-export-bundle.v2-legacy-authority");
        let acceptances = fs::read(dir.join("task_acceptances.jsonl")).expect("acceptances");
        assert!(split_nonempty_lines(&acceptances).is_empty());
        let report = verify_bundle(&dir).expect("verify");
        assert!(report.valid, "{:#?}", report.errors);
        // its place is counted once, with one row for each target year
        let years = fs::read(dir.join("place_year_states.jsonl")).expect("place years");
        let rows: Vec<Value> = split_nonempty_lines(&years)
            .into_iter()
            .map(|(_, line)| serde_json::from_str(line).expect("row"))
            .collect();
        let sites: BTreeSet<&str> = rows
            .iter()
            .filter_map(|row| row["site_id"].as_str())
            .collect();
        assert_eq!(sites.len(), 1);
        assert_eq!(rows.len(), 4);
    }

    /// The fallback picks the task's newest accepted decision, as the
    /// exporter does, whatever order the rows are in; a task with no
    /// acceptance row and no accepted decision has no authority.
    #[test]
    fn a_task_with_no_acceptance_row_takes_its_newest_accepted_decision() {
        // two accepted decisions on one task with no acceptance row: the
        // older names draft-0, the newer draft-1, and only the draft whose
        // status is given is accepted_for_export
        let legacy = |order: [usize; 2], accepted_draft: &str| {
            let mut rows = valid_rows();
            rows.task_acceptances.clear();
            let mut newer = rows.review_decisions[0].clone();
            newer["created_at"] = json!(2);
            let mut older = newer.clone();
            older["review_decision_id"] = json!("decision-0");
            older["evidence_draft_id"] = json!("draft-0");
            older["created_at"] = json!(1);
            let pair = [older, newer];
            rows.review_decisions = order.iter().map(|&i| pair[i].clone()).collect();
            let mut draft_0 = rows.evidence_drafts[0].clone();
            draft_0["evidence_draft_id"] = json!("draft-0");
            rows.evidence_drafts.push(draft_0);
            for draft in &mut rows.evidence_drafts {
                let status = if draft["evidence_draft_id"] == json!(accepted_draft) {
                    "accepted_for_export"
                } else {
                    "superseded"
                };
                draft["draft_status"] = json!(status);
            }
            rows
        };
        let verify = |label: &str, rows: &BundleRows| {
            let dir = unique_temp_dir(label);
            let (manifest, disk) = build_bundle(rows);
            write_bundle(&dir, &manifest, &disk);
            let report = verify_bundle(&dir).expect("verify");
            fs::remove_dir_all(&dir).ok();
            report
        };
        for order in [[0, 1], [1, 0]] {
            // the newest decision's draft is the accepted one
            let report = verify("legacy-newest", &legacy(order, "draft-1"));
            assert!(report.valid, "order {order:?}: {:#?}", report.errors);
            // the older decision's draft is: the newest still rules
            let report = verify("legacy-older", &legacy(order, "draft-0"));
            assert!(
                report.errors.iter().any(|error| error.check == "acceptance"
                    && error.message.contains("\"draft-1\"'s draft_status")),
                "order {order:?}: {:#?}",
                report.errors
            );
        }
        // no acceptance row and no accepted decision
        let mut rows = valid_rows();
        rows.task_acceptances.clear();
        rows.review_decisions[0]["decision_status"] = json!("needs_changes");
        let report = verify("legacy-none", &rows);
        assert!(report.errors.iter().any(|error| error.check == "acceptance"
            && error.message.contains("no accepted_for_export decision")));
    }

    fn v2_fixture() -> std::path::PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../schemas/fixtures/pow-export-bundle.v2")
    }

    fn v1_fixture() -> std::path::PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../schemas/fixtures/pow-export-bundle.v1")
    }

    /// A copy of the v2 fixture, edited by `change`, with its manifest's
    /// files[] and manifest_hash recomputed, so only the edit can fail.
    fn resealed_v2_copy(label: &str, change: impl Fn(&Path)) -> std::path::PathBuf {
        resealed_copy(&v2_fixture(), label, change)
    }

    /// A copy of a fixture bundle, edited by `change`, whose manifest's
    /// files[] is rewritten to list exactly the files then in the
    /// directory, with their hashes, lengths and counts, and whose
    /// manifest_hash is recomputed: the manifest and the directory agree,
    /// so only what the edit did to the content can fail.
    fn resealed_copy(fixture: &Path, label: &str, change: impl Fn(&Path)) -> std::path::PathBuf {
        let dir = unique_temp_dir(label);
        for entry in fs::read_dir(fixture).expect("read fixture") {
            let entry = entry.expect("fixture entry");
            fs::copy(entry.path(), dir.join(entry.file_name())).expect("copy fixture file");
        }
        change(&dir);
        let manifest_text =
            fs::read_to_string(dir.join("export_manifest.json")).expect("read manifest");
        let mut manifest: Map<String, Value> =
            serde_json::from_str(&manifest_text).expect("parse manifest");
        let declared: BTreeMap<String, Map<String, Value>> = manifest["files"]
            .as_array()
            .expect("files[]")
            .iter()
            .map(|entry| {
                let entry = entry.as_object().expect("entry").clone();
                (
                    entry["filename"].as_str().expect("filename").to_owned(),
                    entry,
                )
            })
            .collect();
        let mut on_disk: Vec<String> = fs::read_dir(&dir)
            .expect("read copy")
            .map(|entry| {
                entry
                    .expect("entry")
                    .file_name()
                    .to_string_lossy()
                    .into_owned()
            })
            .filter(|name| name != "export_manifest.json" && name != "SHA256SUMS")
            .collect();
        on_disk.sort();
        let mut files = Vec::new();
        for filename in on_disk {
            let bytes = fs::read(dir.join(&filename)).expect("read file");
            let mut entry = declared.get(&filename).cloned().unwrap_or_else(|| {
                let mut entry = Map::new();
                entry.insert("filename".to_owned(), json!(filename));
                entry.insert("content_type".to_owned(), json!("application/x-ndjson"));
                entry
            });
            entry.insert("sha256".to_owned(), json!(sha256_hex(&bytes)));
            entry.insert("byte_length".to_owned(), json!(bytes.len()));
            if let Ok(Some(count)) = count_records(&filename, &bytes) {
                entry.insert("record_count".to_owned(), json!(count));
            }
            files.push(Value::Object(entry));
        }
        manifest.insert("files".to_owned(), Value::Array(files));
        let sealed = seal_manifest(manifest);
        let text = serde_json::to_string_pretty(&sealed).expect("serialise manifest") + "\n";
        fs::write(dir.join("export_manifest.json"), text).expect("write manifest");
        dir
    }

    fn append_first_line(path: &Path) {
        let text = fs::read_to_string(path).expect("read file");
        let first = text.lines().next().expect("a first line").to_owned();
        fs::write(path, format!("{text}{first}\n")).expect("write file");
    }

    #[test]
    fn a_v2_place_year_with_two_rows_is_detected() {
        let dir = resealed_v2_copy("v2-duplicate-year", |dir| {
            append_first_line(&dir.join("place_year_states.jsonl"));
        });
        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(
            report.errors.iter().any(|error| error.check == "counting"
                && error.message.contains("more than one row for"))
        );
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_v2_place_with_a_missing_year_is_detected() {
        let dir = resealed_v2_copy("v2-missing-year", |dir| {
            let path = dir.join("place_year_states.jsonl");
            let text = fs::read_to_string(&path).expect("read file");
            let kept: Vec<&str> = text.lines().skip(1).collect();
            fs::write(&path, kept.join("\n") + "\n").expect("write file");
        });
        let report = verify_bundle(&dir).expect("verify");
        assert!(
            report
                .errors
                .iter()
                .any(|error| error.check == "counting" && error.message.contains("has no row for"))
        );
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_v2_wide_csv_with_two_rows_for_one_site_is_detected() {
        let dir = resealed_v2_copy("v2-wide-duplicate", |dir| {
            let path = dir.join("site_evidence_wide.csv");
            let text = fs::read_to_string(&path).expect("read file");
            let row = text.lines().nth(1).expect("a data row").to_owned();
            fs::write(&path, format!("{text}{row}\n")).expect("write file");
        });
        let report = verify_bundle(&dir).expect("verify");
        assert!(report.errors.iter().any(|error| error.check == "counting"
            && error.file.as_deref() == Some("site_evidence_wide.csv")));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_v2_place_row_for_a_private_task_is_detected() {
        let dir = resealed_v2_copy("v2-private", |dir| {
            let path = dir.join("evidence_drafts.jsonl");
            let text = fs::read_to_string(&path).expect("read file");
            assert!(text.contains("\"privacy_flag\":\"clear\""));
            fs::write(
                &path,
                text.replace(
                    "\"privacy_flag\":\"clear\"",
                    "\"privacy_flag\":\"restricted\"",
                ),
            )
            .expect("write file");
        });
        let report = verify_bundle(&dir).expect("verify");
        assert!(report.errors.iter().any(|error| error.check == "privacy"
            && error.file.as_deref() == Some("place_year_states.jsonl")));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_v2_task_with_a_restricted_period_on_a_clear_draft_is_private() {
        let dir = resealed_v2_copy("v2-private-period", |dir| {
            let path = dir.join("site_occupancies.jsonl");
            let text = fs::read_to_string(&path).expect("read file");
            assert!(text.contains("\"privacy_flag\":\"clear\""));
            fs::write(
                &path,
                text.replace(
                    "\"privacy_flag\":\"clear\"",
                    "\"privacy_flag\":\"restricted\"",
                ),
            )
            .expect("write file");
        });
        let report = verify_bundle(&dir).expect("verify");
        assert!(report.errors.iter().any(|error| error.check == "privacy"
            && error.file.as_deref() == Some("place_year_states.jsonl")));
        assert!(report.errors.iter().any(|error| error.check == "privacy"
            && error.file.as_deref() == Some("place_registry.jsonl")));
        fs::remove_dir_all(&dir).ok();
    }

    // replaces the first data row's site_id cell in the wide csv
    fn rewrite_wide_site_id(dir: &Path, site_id: &str) {
        let path = dir.join("site_evidence_wide.csv");
        let text = fs::read_to_string(&path).expect("read file");
        let mut lines: Vec<String> = text.lines().map(str::to_owned).collect();
        let row = lines[1].clone();
        let rest = row.split_once(',').expect("a site_id cell").1;
        lines[1] = format!("{site_id},{rest}");
        fs::write(&path, lines.join("\n") + "\n").expect("write file");
    }

    #[test]
    fn a_v2_wide_row_without_a_site_id_is_detected() {
        let dir = resealed_v2_copy("v2-wide-blank", |dir| rewrite_wide_site_id(dir, ""));
        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(report.errors.iter().any(|error| error.check == "counting"
            && error.file.as_deref() == Some("site_evidence_wide.csv")
            && error.message.contains("carries no site_id")));
        // the active place then has no wide row
        assert!(report.errors.iter().any(|error| error.check == "counting"
            && error.message.contains("has no row")
            && error.file.as_deref() == Some("site_evidence_wide.csv")));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_v2_wide_row_for_a_place_the_registry_does_not_hold_is_detected() {
        let dir = resealed_v2_copy("v2-wide-stray", |dir| {
            rewrite_wide_site_id(dir, "osm:node/1")
        });
        let report = verify_bundle(&dir).expect("verify");
        assert!(report.errors.iter().any(|error| error.check == "counting"
            && error.message.contains("is not an active place")
            && error.file.as_deref() == Some("site_evidence_wide.csv")));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_v2_year_added_for_every_place_is_detected() {
        let dir = resealed_v2_copy("v2-extra-year", |dir| {
            let path = dir.join("place_year_states.jsonl");
            let text = fs::read_to_string(&path).expect("read file");
            // one more year, 2999, for every place: the grid stays full, so
            // only the header comparison can catch it
            let first_year =
                serde_json::from_str::<Map<String, Value>>(text.lines().next().expect("a row"))
                    .expect("row")["target_year"]
                    .clone();
            let mut extra = String::new();
            for line in text.lines() {
                let mut row: Map<String, Value> = serde_json::from_str(line).expect("row");
                if row["target_year"] == first_year {
                    row.insert("target_year".to_owned(), json!(2999));
                    extra.push_str(&serde_json::to_string(&row).expect("row json"));
                    extra.push('\n');
                }
            }
            assert!(!extra.is_empty());
            fs::write(&path, format!("{text}{extra}")).expect("write file");
        });
        let report = verify_bundle(&dir).expect("verify");
        assert!(report.errors.iter().any(|error| error.check == "counting"
            && error.message.contains("not a target year of the bundle")));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_v2_bundle_with_active_places_and_an_empty_wide_csv_is_detected() {
        let dir = resealed_v2_copy("v2-empty-wide", |dir| {
            fs::write(dir.join("site_evidence_wide.csv"), "").expect("write file");
        });
        let report = verify_bundle(&dir).expect("verify");
        assert!(report.errors.iter().any(|error| error.check == "counting"
            && error.file.as_deref() == Some("site_evidence_wide.csv")
            && error.message.contains("has no rows")));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_v2_bundle_for_a_country_with_no_waves_needs_no_place_years() {
        let dir = resealed_v2_copy("v2-no-waves", |dir| {
            let path = dir.join("site_evidence_wide.csv");
            let text = fs::read_to_string(&path).expect("read file");
            let mut reader = csv::ReaderBuilder::new().from_reader(text.as_bytes());
            let headers = reader.headers().expect("headers").clone();
            let keep: Vec<usize> = headers
                .iter()
                .enumerate()
                .filter(|(_, name)| !name.starts_with("target_year_"))
                .map(|(index, _)| index)
                .collect();
            let mut writer = csv::Writer::from_writer(Vec::new());
            writer
                .write_record(keep.iter().map(|&index| &headers[index]))
                .expect("header");
            for record in reader.records() {
                let record = record.expect("record");
                writer
                    .write_record(keep.iter().map(|&index| &record[index]))
                    .expect("record");
            }
            fs::write(&path, writer.into_inner().expect("csv bytes")).expect("write file");
            fs::write(dir.join("place_year_states.jsonl"), "").expect("write file");
        });
        let report = verify_bundle(&dir).expect("verify");
        assert!(
            !report.errors.iter().any(|error| error.check == "counting"),
            "{:#?}",
            report.errors
        );
        fs::remove_dir_all(&dir).ok();
    }

    // sets one named cell of every data row of a bundle's wide csv
    fn set_wide_cell(dir: &Path, column: &str, value: &str) {
        let path = dir.join("site_evidence_wide.csv");
        let text = fs::read_to_string(&path).expect("read file");
        let mut reader = csv::ReaderBuilder::new().from_reader(text.as_bytes());
        let headers = reader.headers().expect("headers").clone();
        let index = headers
            .iter()
            .position(|name| name == column)
            .expect("the column");
        let mut writer = csv::Writer::from_writer(Vec::new());
        writer.write_record(&headers).expect("header");
        for record in reader.records() {
            let mut cells: Vec<String> =
                record.expect("record").iter().map(str::to_owned).collect();
            cells[index] = value.to_owned();
            writer.write_record(&cells).expect("record");
        }
        fs::write(&path, writer.into_inner().expect("csv bytes")).expect("write file");
    }

    #[test]
    fn a_bundle_missing_a_member_its_contract_requires_is_refused() {
        let template_dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../docs/templates/ra-historical-site-evidence");
        for (fixture, label) in [(v1_fixture(), "v1"), (v2_fixture(), "v2")] {
            // the file is gone from the directory and from the manifest,
            // which is rehashed: only the contract can catch it
            let dir = resealed_copy(&fixture, &format!("{label}-missing-member"), |dir| {
                fs::remove_file(dir.join("derived_year_locations.jsonl")).expect("remove file");
            });
            let report = verify_bundle(&dir).expect("verify");
            assert!(!report.valid, "{label}");
            assert!(
                report.errors.iter().any(|error| error.check == "files"
                    && error.file.as_deref() == Some("derived_year_locations.jsonl")
                    && error.message.contains("must list")),
                "{label}: {:#?}",
                report.errors
            );
            // the wide csv beside it is then read as a working sheet
            let wide = dir.join("site_evidence_wide.csv");
            if fs::metadata(&wide).expect("wide csv").len() > 0 {
                let summary = crate::validate_csv(&wide, &template_dir).expect("validate");
                assert!(
                    summary
                        .warnings
                        .iter()
                        .any(|warning| warning.message.contains("checked as a working sheet")),
                    "{label}: {:#?}",
                    summary.warnings
                );
                assert!(!summary.errors.is_empty(), "{label}");
            }
            fs::remove_dir_all(&dir).ok();
        }
    }

    #[test]
    fn a_bundle_carrying_a_member_its_contract_does_not_name_is_refused() {
        let dir = resealed_copy(&v1_fixture(), "v1-extra-member", |dir| {
            fs::write(dir.join("place_registry.jsonl"), "").expect("write file");
        });
        let report = verify_bundle(&dir).expect("verify");
        assert!(!report.valid);
        assert!(
            report.errors.iter().any(|error| error.check == "files"
                && error.file.as_deref() == Some("place_registry.jsonl")),
            "{:#?}",
            report.errors
        );
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_v2_wide_status_that_disagrees_with_its_place_year_row_is_detected() {
        // the wide csv says absent where the grid says present, and the
        // grid says absent where the wide csv says present: either way the
        // two files would count a different number of places for 1999
        let wide_changed = resealed_v2_copy("v2-wide-status", |dir| {
            set_wide_cell(dir, "target_year_1999_status", "absent");
        });
        let grid_changed = resealed_v2_copy("v2-grid-status", |dir| {
            let path = dir.join("place_year_states.jsonl");
            let text = fs::read_to_string(&path).expect("read file");
            let mut out = String::new();
            for line in text.lines() {
                let mut row: Map<String, Value> = serde_json::from_str(line).expect("row");
                if row["target_year"] == json!(1999) {
                    assert_eq!(row["status"], json!("present"));
                    row.insert("status".to_owned(), json!("absent"));
                }
                out.push_str(&serde_json::to_string(&row).expect("row json"));
                out.push('\n');
            }
            fs::write(&path, out).expect("write file");
        });
        for dir in [wide_changed, grid_changed] {
            let report = verify_bundle(&dir).expect("verify");
            assert!(!report.valid);
            assert!(
                report.errors.iter().any(|error| error.check == "counting"
                    && error.file.as_deref() == Some("site_evidence_wide.csv")
                    && error.message.contains("for 1999")
                    && error.message.contains("place_year_states.jsonl")),
                "{:#?}",
                report.errors
            );
            fs::remove_dir_all(&dir).ok();
        }
        // the shipped bundle's two files agree
        assert!(verify_bundle(&v2_fixture()).expect("verify").valid);
    }

    #[test]
    fn a_verified_v1_bundle_wide_csv_needs_no_site_id_and_stages() {
        let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let template_dir = repo.join("docs/templates/ra-historical-site-evidence");
        // a non-empty v1 bundle: its wide csv has the pre-0.1.7 header,
        // which has no site_id column
        let dir = resealed_copy(&v1_fixture(), "v1-wide-rows", |dir| {
            let header: Vec<&str> = crate::LEGACY_WIDE_HEADER.trim().split(',').collect();
            assert!(!header.contains(&"site_id"));
            let values: BTreeMap<&str, &str> = BTreeMap::from([
                ("evidence_row_id", "row-1"),
                ("country_code", "NZ"),
                ("source_type", "denominational_directory"),
                ("matched_current_site_id", "n701"),
                ("target_year_2018_status", "present"),
                ("privacy_flag", "clear"),
                ("licence_flag", "clear"),
            ]);
            let mut writer = csv::Writer::from_writer(Vec::new());
            writer.write_record(&header).expect("header");
            writer
                .write_record(
                    header
                        .iter()
                        .map(|name| values.get(name).copied().unwrap_or("")),
                )
                .expect("row");
            fs::write(
                dir.join("site_evidence_wide.csv"),
                writer.into_inner().expect("csv bytes"),
            )
            .expect("write file");
        });
        let report = verify_bundle(&dir).expect("verify");
        assert!(report.valid, "{:#?}", report.errors);
        let wide = dir.join("site_evidence_wide.csv");
        let summary = crate::validate_csv(&wide, &template_dir).expect("validate");
        assert_eq!(summary.records_checked, 1);
        assert!(summary.errors.is_empty(), "{:#?}", summary.errors);
        assert!(summary.warnings.is_empty(), "{:#?}", summary.warnings);
        // staging reads it through the same validator; the database sits
        // outside the bundle, which lists every file beside the manifest
        let db = unique_temp_dir("v1-wide-rows-db").join("staging.sqlite");
        let outcome = crate::stage(crate::StageArgs {
            input: wide,
            db: db.clone(),
            schema_dir: repo.join("schemas"),
            template_dir,
            format: crate::InputFormat::Auto,
            report: ReportFormat::Text,
        })
        .expect("stage");
        match outcome {
            crate::StageOutcome::Staged(summary) => assert_eq!(summary.records_stored, 1),
            crate::StageOutcome::Rejected(summary) => panic!("refused: {:#?}", summary.errors),
        }
        fs::remove_dir_all(db.parent().expect("db dir")).ok();
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_verified_v2_bundle_wide_row_that_is_not_cleared_is_refused() {
        let template_dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../docs/templates/ra-historical-site-evidence");
        let dir = resealed_v2_copy("v2-wide-restricted", |dir| {
            set_wide_cell(dir, "privacy_flag", "restricted");
        });
        let report = verify_bundle(&dir).expect("verify");
        assert!(report.valid, "{:#?}", report.errors);
        let summary = crate::validate_csv(&dir.join("site_evidence_wide.csv"), &template_dir)
            .expect("validate");
        assert!(
            summary
                .errors
                .iter()
                .any(|error| error.field.as_deref() == Some("privacy_flag")),
            "{:#?}",
            summary.errors
        );
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_v2_manifest_without_a_place_file_is_detected() {
        let dir = resealed_v2_copy("v2-missing-file", |dir| {
            fs::remove_file(dir.join("place_links.jsonl")).expect("remove file");
        });
        let report = verify_bundle(&dir).expect("verify");
        assert!(report.errors.iter().any(|error| error.check == "files"
            && error.file.as_deref() == Some("place_links.jsonl")
            && error.message.contains("must list")));
        fs::remove_dir_all(&dir).ok();
    }

    /// The committed v1 fixture bundle (schemas/fixtures/pow-export-bundle.v1),
    /// the last one the builder wrote under v1, must still verify: the
    /// reader accepts both contracts.
    #[test]
    fn the_committed_typescript_fixture_bundle_verifies() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../schemas/fixtures/pow-export-bundle.v1");
        let report = verify_bundle(&dir).expect("verify");
        assert!(
            report.valid,
            "expected the committed fixture bundle to verify, got errors: {:#?}",
            report.errors
        );
    }

    /// The supported curator path end to end: the fixture folded back into
    /// the shape `exports:getExportBundle` returns, written out by
    /// scripts/materialise_convex_export.py, then verified here. Review of
    /// PR #112 (2026-09-12) found the materialiser dropping a declared file,
    /// which only this path catches.
    #[test]
    fn a_bundle_materialised_by_the_python_script_verifies() {
        for contract in ["pow-export-bundle.v1", "pow-export-bundle.v2"] {
            materialise_and_verify(contract);
        }
    }

    fn materialise_and_verify(contract: &str) {
        let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let fixture = repo.join("schemas/fixtures").join(contract);
        let manifest_text =
            fs::read_to_string(fixture.join("export_manifest.json")).expect("read manifest");
        let manifest: Value = serde_json::from_str(&manifest_text).expect("parse manifest");

        // one `files.<key>` string per declared file, key = filename with
        // dots as underscores (convex/exports.ts FILE_KEYS), manifest verbatim
        let mut files = Map::new();
        files.insert(
            "export_manifest_json".to_owned(),
            Value::String(manifest_text),
        );
        for entry in manifest["files"].as_array().expect("files[]") {
            let filename = entry["filename"].as_str().expect("filename");
            let text = fs::read_to_string(fixture.join(filename)).expect("read fixture file");
            files.insert(filename.replace('.', "_"), Value::String(text));
        }
        let bundle = json!({ "export_manifest": manifest, "files": files });

        let dir = unique_temp_dir(&format!("materialised-{contract}"));
        let bundle_path = dir.join("bundle.json");
        fs::write(
            &bundle_path,
            serde_json::to_vec(&bundle).expect("encode bundle"),
        )
        .expect("write bundle");
        let out = dir.join("out");
        let status = std::process::Command::new("python3")
            .arg(repo.join("scripts/materialise_convex_export.py"))
            .arg(&bundle_path)
            .arg("--output-dir")
            .arg(&out)
            .stdout(std::process::Stdio::null())
            .status()
            .expect("python3 must be on PATH to run the materialiser");
        assert!(status.success(), "materialiser exited with {status}");

        let report = verify_bundle(&out).expect("verify");
        assert!(
            report.valid,
            "expected the materialised bundle to verify, got errors: {:#?}",
            report.errors
        );
        fs::remove_dir_all(&dir).ok();
    }
}
