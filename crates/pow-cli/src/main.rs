use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::net::IpAddr;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::time::{SystemTime, UNIX_EPOCH};

use anyhow::{Context, Result, bail};
use chrono::{DateTime, Days, NaiveDate, Utc};
use clap::{Parser, Subcommand, ValueEnum};
use jsonschema::{Registry, Validator};
use rusqlite::{Connection, params};
use serde::Deserializer;
use serde::Serialize;
use serde::de::{self, DeserializeSeed, MapAccess, SeqAccess, Visitor};
use serde_json::Value;
use sha2::{Digest, Sha256};

mod canonical;
mod export;

const PROPOSE_VERSION: &str = "pow-propose.v1";
const AGENT_REVIEW_SCHEMA_VERSION: &str = "agent-review-bundle.v1";
const AGENT_REVIEW_MAX_BYTES: usize = 64 * 1024;
const AGENT_REVIEW_MAX_DEPTH: usize = 32;
// pinned source allowlists by version; a dossier naming any other version is refused.
const AGENT_ALLOWLISTS: &[(&str, &str)] = &[(
    "nz-v1",
    include_str!("../../../scripts/agent_research/fixtures/allowlist-nz-v1.json"),
)];
// the bundle schema a dossier's free text is screened against, pinned at build time.
const AGENT_BUNDLE_SCHEMA: &str =
    include_str!("../../../scripts/agent_research/schemas/agent-review-bundle.v1.json");
// the audited fields that may hold a hex digest, shared with lib.py and agentIntake.ts.
const SCREEN_POLICY: &str =
    include_str!("../../../scripts/agent_research/schemas/screen-policy.v1.json");

#[derive(Parser, Debug)]
#[command(name = "pow")]
#[command(about = "Places of Worship data revision tooling")]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand, Debug)]
enum Commands {
    /// Validate RA evidence CSVs or revision JSON/JSONL files.
    Validate(ValidateArgs),
    /// Validate an untrusted, provisional internal agent review bundle.
    ValidateAgent(ValidateAgentArgs),
    /// Validate and write a batch into the local staging database.
    Stage(StageArgs),
    /// Emit draft change-event JSONL from a staged RA evidence batch.
    Propose(ProposeArgs),
    /// Render a reviewer report for a batch of staged or proposed change events.
    Diff(DiffArgs),
    /// Hash or verify a content-addressed review object.
    Object(ObjectArgs),
    /// Verify a materialised frozen export bundle.
    Export(ExportArgs),
}

#[derive(Parser, Debug)]
struct ObjectArgs {
    #[command(subcommand)]
    action: ObjectAction,
}

#[derive(Subcommand, Debug)]
enum ObjectAction {
    /// Print the pow-object.v1 hash of a JSON document.
    Hash(ObjectHashArgs),
    /// Check a content-addressed envelope against the hash contract.
    Verify(ObjectVerifyArgs),
}

#[derive(Parser, Debug)]
struct ObjectHashArgs {
    /// JSON document to hash.
    input: PathBuf,

    /// Report format.
    #[arg(long, value_enum, default_value_t = ReportFormat::Text)]
    report: ReportFormat,
}

#[derive(Parser, Debug)]
struct ObjectVerifyArgs {
    /// Content-addressed envelope to verify.
    input: PathBuf,

    /// Report format.
    #[arg(long, value_enum, default_value_t = ReportFormat::Text)]
    report: ReportFormat,
}

#[derive(Parser, Debug)]
struct ExportArgs {
    #[command(subcommand)]
    action: ExportAction,
}

#[derive(Subcommand, Debug)]
enum ExportAction {
    /// Check a materialised export bundle directory against its frozen manifest.
    Verify(ExportVerifyArgs),
}

#[derive(Parser, Debug)]
struct ExportVerifyArgs {
    /// Materialised bundle directory (the output of scripts/materialise_convex_export.py).
    dir: PathBuf,

    /// Report format.
    #[arg(long, value_enum, default_value_t = ReportFormat::Text)]
    report: ReportFormat,
}

#[derive(Parser, Debug)]
struct ValidateAgentArgs {
    /// Internal agent review bundle to validate.
    input: PathBuf,

    /// Self-contained JSON Schema for the bundle.
    #[arg(
        long,
        default_value = "scripts/agent_research/schemas/agent-review-bundle.v1.json"
    )]
    schema: PathBuf,

    /// Report format.
    #[arg(long, value_enum, default_value_t = ReportFormat::Text)]
    report: ReportFormat,
}

#[derive(Parser, Debug)]
struct ValidateArgs {
    /// Input file to validate.
    input: PathBuf,

    /// Directory containing JSON Schemas.
    #[arg(long, default_value = "schemas")]
    schema_dir: PathBuf,

    /// Directory containing RA CSV templates and controlled vocabularies.
    #[arg(long, default_value = "docs/templates/ra-historical-site-evidence")]
    template_dir: PathBuf,

    /// Input format. Auto uses the file extension.
    #[arg(long, value_enum, default_value_t = InputFormat::Auto)]
    format: InputFormat,

    /// Report format.
    #[arg(long, value_enum, default_value_t = ReportFormat::Text)]
    report: ReportFormat,

    /// Apply gates required before public map or download export.
    #[arg(long)]
    for_public_export: bool,
}

#[derive(Parser, Debug)]
struct StageArgs {
    /// Input file to validate and stage.
    input: PathBuf,

    /// Local SQLite staging database.
    #[arg(long, default_value = ".pow/staging.sqlite")]
    db: PathBuf,

    /// Directory containing JSON Schemas.
    #[arg(long, default_value = "schemas")]
    schema_dir: PathBuf,

    /// Directory containing RA CSV templates and controlled vocabularies.
    #[arg(long, default_value = "docs/templates/ra-historical-site-evidence")]
    template_dir: PathBuf,

    /// Input format. Auto uses the file extension.
    #[arg(long, value_enum, default_value_t = InputFormat::Auto)]
    format: InputFormat,

    /// Report format.
    #[arg(long, value_enum, default_value_t = ReportFormat::Text)]
    report: ReportFormat,
}

#[derive(Parser, Debug)]
struct ProposeArgs {
    /// Staged batch id to translate into draft change events.
    batch_id: String,

    /// Local SQLite staging database.
    #[arg(long, default_value = ".pow/staging.sqlite")]
    db: PathBuf,

    /// Directory containing JSON Schemas.
    #[arg(long, default_value = "schemas")]
    schema_dir: PathBuf,

    /// Persist the emitted events as a derived stage batch so `pow diff`
    /// can read them. Without this flag, events go to stdout only.
    #[arg(long)]
    persist: bool,
}

#[derive(Parser, Debug)]
struct DiffArgs {
    /// Batch id whose change events should be diffed.
    /// Use the derived batch id printed by `pow propose --persist`,
    /// or the id of any batch staged as JSONL change events.
    batch_id: String,

    /// Local SQLite staging database.
    #[arg(long, default_value = ".pow/staging.sqlite")]
    db: PathBuf,

    /// Directory containing JSON Schemas.
    #[arg(long, default_value = "schemas")]
    schema_dir: PathBuf,

    /// Report format.
    #[arg(long, value_enum, default_value_t = ReportFormat::Text)]
    report: ReportFormat,
}

#[derive(Clone, Copy, Debug, ValueEnum)]
enum InputFormat {
    Auto,
    Csv,
    Json,
    Jsonl,
}

impl InputFormat {
    fn label(self) -> &'static str {
        match self {
            InputFormat::Auto => "auto",
            InputFormat::Csv => "csv",
            InputFormat::Json => "json",
            InputFormat::Jsonl => "jsonl",
        }
    }
}

#[derive(Clone, Copy, Debug, ValueEnum)]
enum ReportFormat {
    Text,
    Json,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum ValidationMode {
    Staging,
    PublicExport,
}

#[derive(Clone, Debug, Serialize)]
struct ValidationSummary {
    input: String,
    format: String,
    records_checked: usize,
    errors: Vec<Diagnostic>,
    warnings: Vec<Diagnostic>,
}

#[derive(Clone, Debug, Serialize)]
struct Diagnostic {
    record: Option<usize>,
    field: Option<String>,
    path: Option<String>,
    message: String,
}

#[derive(Clone, Debug, Serialize)]
struct StageSummary {
    batch_id: String,
    db_path: String,
    input: String,
    format: String,
    input_sha256: String,
    input_bytes: usize,
    staged_at: String,
    records_checked: usize,
    records_stored: usize,
    warnings: Vec<Diagnostic>,
}

#[derive(Debug)]
enum StageOutcome {
    Staged(StageSummary),
    Rejected(ValidationSummary),
}

#[derive(Debug)]
struct StageRecord {
    record_index: usize,
    record_kind: &'static str,
    raw_record: String,
    parsed_json: Option<Value>,
}

impl ValidationSummary {
    fn new(input: &Path, format: &str) -> Self {
        Self {
            input: input.display().to_string(),
            format: format.to_string(),
            records_checked: 0,
            errors: Vec::new(),
            warnings: Vec::new(),
        }
    }

    fn error(
        &mut self,
        record: Option<usize>,
        field: Option<&str>,
        path: Option<&str>,
        message: impl Into<String>,
    ) {
        self.errors.push(Diagnostic {
            record,
            field: field.map(str::to_owned),
            path: path.map(str::to_owned),
            message: message.into(),
        });
    }

    fn warning(
        &mut self,
        record: Option<usize>,
        field: Option<&str>,
        path: Option<&str>,
        message: impl Into<String>,
    ) {
        self.warnings.push(Diagnostic {
            record,
            field: field.map(str::to_owned),
            path: path.map(str::to_owned),
            message: message.into(),
        });
    }
}

fn main() -> ExitCode {
    let cli = Cli::parse();
    match run(cli) {
        Ok(has_errors) => {
            if has_errors {
                ExitCode::from(1)
            } else {
                ExitCode::SUCCESS
            }
        }
        Err(error) => {
            eprintln!("error: {error:#}");
            ExitCode::from(2)
        }
    }
}

fn run(cli: Cli) -> Result<bool> {
    match cli.command {
        Commands::Validate(args) => {
            let report = args.report;
            let summary = validate(args)?;
            match report {
                ReportFormat::Text => print_text_summary(&summary)?,
                ReportFormat::Json => print_json_summary(&summary)?,
            }
            Ok(!summary.errors.is_empty())
        }
        Commands::ValidateAgent(args) => {
            let report_format = args.report;
            let report = validate_agent(args)?;
            match report_format {
                ReportFormat::Text => print_agent_validation_text(&report),
                ReportFormat::Json => println!("{}", serde_json::to_string(&report)?),
            }
            Ok(!report.valid)
        }
        Commands::Stage(args) => {
            let report = args.report;
            let outcome = stage(args)?;
            match &outcome {
                StageOutcome::Staged(summary) => match report {
                    ReportFormat::Text => print_stage_text_summary(summary)?,
                    ReportFormat::Json => print_stage_json_summary(summary)?,
                },
                StageOutcome::Rejected(summary) => match report {
                    ReportFormat::Text => {
                        println!("pow stage: validation failed; no staging write performed");
                        print_text_summary(summary)?;
                    }
                    ReportFormat::Json => print_json_summary(summary)?,
                },
            }
            Ok(matches!(outcome, StageOutcome::Rejected(_)))
        }
        Commands::Propose(args) => {
            let persist = args.persist;
            let db_path = args.db.clone();
            let source_batch_id = args.batch_id.clone();
            let events = propose(args)?;
            for event in &events {
                println!("{}", serde_json::to_string(event)?);
            }
            if persist {
                let derived_batch_id = persist_proposed_batch(&db_path, &source_batch_id, &events)?;
                eprintln!(
                    "pow propose: persisted {} event(s) as derived batch {} (source {})",
                    events.len(),
                    derived_batch_id,
                    source_batch_id
                );
            }
            Ok(false)
        }
        Commands::Diff(args) => {
            let report = args.report;
            let outcome = diff(args)?;
            match report {
                ReportFormat::Text => print_diff_text_report(&outcome)?,
                ReportFormat::Json => print_diff_json_report(&outcome)?,
            }
            Ok(false)
        }
        Commands::Object(args) => canonical::run_object(args),
        Commands::Export(args) => export::run_export(args),
    }
}

fn validate(args: ValidateArgs) -> Result<ValidationSummary> {
    let format = detect_format(&args.input, args.format)?;
    let mode = if args.for_public_export {
        ValidationMode::PublicExport
    } else {
        ValidationMode::Staging
    };
    validate_input(
        &args.input,
        format,
        &args.schema_dir,
        &args.template_dir,
        mode,
    )
}

#[derive(Debug, Serialize)]
struct AgentValidationReport {
    valid: bool,
    errors: Vec<String>,
    input_sha256: String,
    schema_version: &'static str,
    provisional: bool,
}

fn validate_agent(args: ValidateAgentArgs) -> Result<AgentValidationReport> {
    let bytes = fs::read(&args.input)
        .with_context(|| format!("failed to read agent bundle {}", args.input.display()))?;
    let input_sha256 = sha256_hex(&bytes);
    let mut report = AgentValidationReport {
        valid: false,
        errors: Vec::new(),
        input_sha256,
        schema_version: AGENT_REVIEW_SCHEMA_VERSION,
        provisional: true,
    };

    if bytes.len() > AGENT_REVIEW_MAX_BYTES {
        report.errors.push(format!(
            "input is {} bytes; maximum is {} bytes",
            bytes.len(),
            AGENT_REVIEW_MAX_BYTES
        ));
        return Ok(report);
    }

    let value = match parse_strict_json(&bytes) {
        Ok(value) => value,
        Err(error) => {
            report.errors.push(format!("invalid JSON: {error}"));
            return Ok(report);
        }
    };

    let schema = read_json(args.schema.clone())?;
    let mut schema_errors = Vec::new();
    collect_external_schema_refs(&schema, "", &mut schema_errors);
    if !schema_errors.is_empty() {
        report.errors.extend(schema_errors);
        return Ok(report);
    }
    let validator = match jsonschema::options()
        .should_validate_formats(true)
        .build(&schema)
    {
        Ok(validator) => validator,
        Err(error) => {
            report.errors.push(format!("invalid local schema: {error}"));
            return Ok(report);
        }
    };

    report.errors.extend(
        validator
            .iter_errors(&value)
            // the keyword and location only: the crate's messages quote instance values and keys
            .map(|error| {
                format!(
                    "schema {}: fails {}",
                    error.instance_path(),
                    error.kind().keyword()
                )
            }),
    );
    validate_agent_semantics(&value, &mut report.errors);
    report.valid = report.errors.is_empty();
    Ok(report)
}

fn print_agent_validation_text(report: &AgentValidationReport) {
    if report.valid {
        println!("pow validate-agent: valid provisional bundle");
    } else {
        println!("pow validate-agent: invalid provisional bundle");
        for error in &report.errors {
            println!("- {}", terminal_safe(error));
        }
    }
}

fn collect_external_schema_refs(value: &Value, path: &str, errors: &mut Vec<String>) {
    match value {
        Value::Object(object) => {
            if let Some(reference) = object.get("$ref").and_then(Value::as_str)
                && !reference.starts_with('#')
            {
                errors.push(format!(
                    "schema {path}: external $ref {reference:?} is not allowed"
                ));
            }
            for (key, child) in object {
                let child_path = if path.is_empty() {
                    format!("/{key}")
                } else {
                    format!("{path}/{key}")
                };
                collect_external_schema_refs(child, &child_path, errors);
            }
        }
        Value::Array(array) => {
            for (index, child) in array.iter().enumerate() {
                collect_external_schema_refs(child, &format!("{path}/{index}"), errors);
            }
        }
        _ => {}
    }
}

fn validate_agent_semantics(value: &Value, errors: &mut Vec<String>) {
    let Some(root) = value.as_object() else {
        return;
    };
    let Some(dossier) = root.get("dossier").and_then(Value::as_object) else {
        return;
    };
    let Some(review) = root.get("review").and_then(Value::as_object) else {
        return;
    };

    if dossier
        .get("place")
        .and_then(Value::as_object)
        .and_then(|place| place.get("country_code"))
        .and_then(Value::as_str)
        != Some("NZ")
    {
        errors.push("/dossier/place/country_code: only NZ bundles are accepted".to_owned());
    }

    let allowlist = agent_allowlist(dossier, errors);
    // every string of the whole bundle, dossier, reviewer text and both run manifests: a
    // phone number, email address or honorific-led name anywhere is refused, and so is a
    // hex-hash-shaped value outside a designated hash field.
    let screen_root: Value =
        serde_json::from_str(AGENT_BUNDLE_SCHEMA).expect("pinned bundle schema is valid JSON");
    let policy: Value = serde_json::from_str(SCREEN_POLICY).expect("screen policy is valid JSON");
    let rule = &policy["cited_name_rules"]["public_source_cited.v1"];
    let admission = cited_name_coverage(
        dossier,
        allowlist.as_ref().and_then(|(version, domains)| {
            let country = dossier.get("place")?.get("country_code")?.as_str()?;
            let source = AGENT_ALLOWLISTS
                .iter()
                .find(|(known, _)| *known == version)?
                .1;
            let pinned: Value = serde_json::from_str(source).ok()?;
            (pinned["country_code"].as_str() == Some(country)).then_some(domains.as_slice())
        }),
        rule,
        errors,
    );
    let hash_fields: BTreeSet<String> = policy["hash_fields"]["agent-review-bundle.v1"]
        .as_object()
        .map(|fields| fields.keys().cloned().collect())
        .unwrap_or_default();
    let mut screened = Vec::new();
    screened_strings(value, &screen_root, &screen_root, "", "", &mut screened);
    for item in screened {
        if contains_unadmitted_detail(
            &item.text,
            &admission,
            rule,
            if item.is_key { "" } else { &item.path },
        ) {
            errors.push(format!(
                "/{}: potential personal details require human handling",
                item.path
            ));
        } else if !(!item.is_key && hash_fields.contains(&item.norm) && is_digest(&item.text))
            && has_hash_token(&item.text)
        {
            errors.push(format!(
                "/{}: hash-shaped value is outside a designated hash field",
                item.path
            ));
        }
    }
    let claims = dossier
        .get("claims")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut claim_ids = BTreeSet::new();
    let mut claim_locators = BTreeMap::new();
    for (index, claim) in claims.iter().enumerate() {
        let path = format!("/dossier/claims/{index}");
        let Some(claim_object) = claim.as_object() else {
            continue;
        };
        if let Some(claim_id) = claim_object.get("claim_id").and_then(Value::as_str)
            && !claim_ids.insert(claim_id.to_owned())
        {
            errors.push(format!("{path}/claim_id: duplicate claim id"));
        }
        if let Some(source) = claim_object.get("source").and_then(Value::as_object) {
            if let Some(locator) = source.get("locator").and_then(Value::as_str) {
                if let Err(reason) = validate_source_locator(locator) {
                    errors.push(format!("{path}/source/locator: {reason}"));
                } else {
                    match canonical_locator_host(locator) {
                        Err(reason) => errors.push(format!("{path}/source/locator: {reason}")),
                        Ok(host) => {
                            if let Some((version, domains)) = &allowlist
                                && !host_allowed(&host, domains)
                            {
                                errors.push(format!(
                                    "{path}/source/locator: host is not on allowlist {version}"
                                ));
                            }
                        }
                    }
                }
                if let Some(claim_id) = claim_object.get("claim_id").and_then(Value::as_str) {
                    claim_locators.insert(claim_id.to_owned(), locator.to_owned());
                }
            }
            for field in ["source_date", "retrieved_at"] {
                if let Some(value) = source.get(field).and_then(Value::as_str)
                    && !value.is_empty()
                    && parse_partial_date(value.split('T').next().unwrap_or(value)).is_none()
                {
                    errors.push(format!("{path}/source/{field}: invalid calendar date"));
                }
            }
        }
        validate_claim_dates(claim_object, &path, errors);
        for field in ["value", "quoted_support", "note"] {
            if claim_object
                .get(field)
                .and_then(Value::as_str)
                .is_some_and(|text| {
                    contains_unadmitted_detail(
                        text,
                        &admission,
                        rule,
                        &format!("dossier.claims[{index}].{field}"),
                    )
                })
            {
                errors.push(format!(
                    "{path}/{field}: potential personal details require human handling"
                ));
            }
        }
    }

    let research_manifest = dossier.get("run_manifest").and_then(Value::as_object);
    let research_backend = research_manifest
        .and_then(|manifest| manifest.get("backend"))
        .and_then(Value::as_str);
    let research_model = research_manifest
        .and_then(|manifest| manifest.get("model_id_requested"))
        .and_then(Value::as_str);
    for (index, claim) in claims.iter().enumerate() {
        let Some(reader) = claim.get("reader").and_then(Value::as_object) else {
            continue;
        };
        if reader.get("backend").and_then(Value::as_str) != research_backend {
            errors.push(format!(
                "/dossier/claims/{index}/reader/backend: inconsistent researcher provenance"
            ));
        }
        let reader_model = reader.get("model_id").and_then(Value::as_str);
        let reported_model = research_manifest
            .and_then(|manifest| manifest.get("model_id_reported"))
            .and_then(Value::as_str);
        if reader_model != research_model
            && Some(reader_model.unwrap_or_default()) != reported_model
        {
            errors.push(format!(
                "/dossier/claims/{index}/reader/model_id: inconsistent researcher provenance"
            ));
        }
    }
    if let Some(status) = dossier.get("status_assessment").and_then(Value::as_object) {
        let claim_ids: BTreeSet<_> = claims
            .iter()
            .filter_map(|claim| claim.get("claim_id").and_then(Value::as_str))
            .collect();
        if let Some(supporting) = status.get("supporting_claim_ids").and_then(Value::as_array) {
            for claim_id in supporting.iter().filter_map(Value::as_str) {
                if !claim_ids.contains(claim_id) {
                    errors.push(
                        "/dossier/status_assessment/supporting_claim_ids: unknown claim".to_owned(),
                    );
                }
            }
        }
        validate_partial_date(
            status.get("asof_date"),
            "/dossier/status_assessment/asof_date",
            errors,
        );
    }
    if let Some(version_chain) = dossier.get("osm_version_chain").and_then(Value::as_array) {
        for (index, entry) in version_chain.iter().enumerate() {
            if let Some(locator) = entry
                .as_object()
                .and_then(|entry| entry.get("locator"))
                .and_then(Value::as_str)
                && let Err(reason) = validate_source_locator(locator)
                    .and_then(|()| canonical_locator_host(locator).map(|_| ()))
            {
                errors.push(format!(
                    "/dossier/osm_version_chain/{index}/locator: {reason}"
                ));
            }
        }
    }

    let checks = review
        .get("claim_checks")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut checked_ids = BTreeSet::new();
    for (index, check) in checks.iter().enumerate() {
        let path = format!("/review/claim_checks/{index}");
        let Some(check_object) = check.as_object() else {
            continue;
        };
        let Some(claim_id) = check_object.get("claim_id").and_then(Value::as_str) else {
            continue;
        };
        if !claim_ids.contains(claim_id) {
            errors.push(format!("{path}/claim_id: no dossier claim with this id"));
        }
        if !checked_ids.insert(claim_id.to_owned()) {
            errors.push(format!("{path}/claim_id: duplicate review claim check"));
        }
        if let Some(source_url) = check_object.get("source_url").and_then(Value::as_str) {
            if let Err(reason) = validate_source_locator(source_url) {
                errors.push(format!("{path}/source_url: {reason}"));
            }
            if claim_locators.get(claim_id).map(String::as_str) != Some(source_url) {
                errors.push(format!(
                    "{path}/source_url: does not exactly equal the claim's source.locator"
                ));
            }
        }
        let outcome = check_object.get("outcome").and_then(Value::as_str);
        let access_method = check_object.get("access_method").and_then(Value::as_str);
        if outcome == Some("supported") && access_method == Some("not_checked") {
            errors.push(format!("{path}: unchecked source cannot be supported"));
        }
    }
    for (index, claim) in claims.iter().enumerate() {
        if let Some(claim_id) = claim.get("claim_id").and_then(Value::as_str)
            && !checked_ids.contains(claim_id)
        {
            errors.push(format!(
                "/review/claim_checks: dossier claim {index} is not covered"
            ));
        }
    }
    let recommendation = review.get("recommendation").and_then(Value::as_str);
    let cultural_flagged = review
        .get("cultural_sensitivity")
        .and_then(Value::as_object)
        .and_then(|value| value.get("flagged"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    if cultural_flagged && recommendation != Some("defer_cultural") {
        errors.push(
            "/review/cultural_sensitivity: flagged review must defer to human judgement".to_owned(),
        );
    }
    if recommendation == Some("accept")
        && checks.iter().any(|check| {
            check.get("outcome").and_then(Value::as_str) != Some("supported")
                || check.get("access_method").and_then(Value::as_str) != Some("opened")
        })
    {
        errors.push(
            "/review/recommendation: accept requires opened, supported checks for every claim"
                .to_owned(),
        );
    }

    // a bundle's quarantine block records only the kind and claim of each withheld detail;
    // the schema refuses values and hashes, and the count must equal the items.
    if let Some(quarantine) = dossier
        .get("personal_details_quarantine")
        .and_then(Value::as_object)
    {
        let items = quarantine
            .get("items")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        if quarantine.get("item_count").and_then(Value::as_u64) != Some(items.len() as u64) {
            errors.push(
                "/dossier/personal_details_quarantine/item_count: must equal the number of items"
                    .to_owned(),
            );
        }
        for (index, item) in items.iter().enumerate() {
            if let Some(claim_id) = item.get("context_claim_id").and_then(Value::as_str)
                && !claim_ids.contains(claim_id)
            {
                errors.push(format!(
                    "/dossier/personal_details_quarantine/items/{index}/context_claim_id: unknown claim"
                ));
            }
        }
    }

    validate_agent_runs(root, dossier, errors);
    validate_agent_digests(root, dossier, errors);
}

/// Designated hash fields must equal the digests of their inputs in this record
/// (screen-policy.v1): the submission key from the dossier id, and the idempotency key from the
/// place, prompt version, requested model and seed source.
fn validate_agent_digests(
    root: &serde_json::Map<String, Value>,
    dossier: &serde_json::Map<String, Value>,
    errors: &mut Vec<String>,
) {
    let text = |value: Option<&Value>| value.and_then(Value::as_str).unwrap_or_default().to_owned();
    let dossier_id = text(dossier.get("dossier_id"));
    if root.get("submission_key").and_then(Value::as_str)
        != Some(sha256_hex(dossier_id.as_bytes()).as_str())
    {
        errors.push("/submission_key: does not match the dossier id".to_owned());
    }
    let place = dossier.get("place");
    let manifest = dossier.get("run_manifest");
    let inputs = [
        text(place.and_then(|place| place.get("place_ref"))),
        text(manifest.and_then(|manifest| manifest.get("prompt_version"))),
        text(manifest.and_then(|manifest| manifest.get("model_id_requested"))),
        text(place.and_then(|place| place.get("seed_source"))),
    ]
    .join("|");
    if manifest
        .and_then(|manifest| manifest.get("idempotency_key"))
        .and_then(Value::as_str)
        != Some(sha256_hex(inputs.as_bytes()).as_str())
    {
        errors.push("/dossier/run_manifest/idempotency_key: does not match its inputs".to_owned());
    }
}

fn validate_agent_runs(
    root: &serde_json::Map<String, Value>,
    dossier: &serde_json::Map<String, Value>,
    errors: &mut Vec<String>,
) {
    let research = root.get("research_run").and_then(Value::as_object);
    let review = root.get("review_run").and_then(Value::as_object);
    let Some(research) = research else { return };
    let Some(review) = review else { return };
    let research_backend = research.get("backend").and_then(Value::as_str);
    let review_backend = review.get("backend").and_then(Value::as_str);
    let research_model = research.get("model_requested").and_then(Value::as_str);
    let review_model = review.get("model_requested").and_then(Value::as_str);

    if research_backend == review_backend {
        errors.push("/research_run/backend and /review_run/backend must differ".to_owned());
    }
    if !agent_run_model_allowed(research_backend, research_model) {
        errors.push(
            "/research_run: backend/model must be claude/sonnet or codex/gpt-5.6-luna".to_owned(),
        );
    }
    if !agent_run_model_allowed(review_backend, review_model) {
        errors.push(
            "/review_run: backend/model must be claude/sonnet or codex/gpt-5.6-luna".to_owned(),
        );
    }
    validate_run_times(research, "/research_run", errors);
    validate_run_times(review, "/review_run", errors);

    if let Some(manifest) = dossier.get("run_manifest").and_then(Value::as_object) {
        if manifest.get("backend").and_then(Value::as_str) != research_backend {
            errors
                .push("/dossier/run_manifest/backend: must match /research_run/backend".to_owned());
        }
        let manifest_model = manifest
            .get("model_id_requested")
            .and_then(Value::as_str)
            .unwrap_or_default();
        if Some(manifest_model) != research_model {
            errors.push(
                "/dossier/run_manifest/model_id_requested: must match the research run model"
                    .to_owned(),
            );
        }
        if manifest.get("exit_status").and_then(Value::as_str) != Some("completed") {
            errors.push(
                "/dossier/run_manifest/exit_status: research attempt was not completed".to_owned(),
            );
        }
        // a model id must come back from the provider; the requested alias is not evidence.
        match manifest.get("model_id_reported").and_then(Value::as_str) {
            Some(reported) if !reported.is_empty() => {
                if Some(reported) != research.get("model_id_reported").and_then(Value::as_str) {
                    errors.push(
                        "/dossier/run_manifest/model_id_reported: must match /research_run/model_id_reported"
                            .to_owned(),
                    );
                }
            }
            _ => errors.push(
                "/dossier/run_manifest/model_id_reported: the provider reported no model id"
                    .to_owned(),
            ),
        }
        validate_run_times(manifest, "/dossier/run_manifest", errors);
    }
}

/// Resolve the dossier's pinned allowlist; an unknown version or another country is an error.
fn agent_allowlist(
    dossier: &serde_json::Map<String, Value>,
    errors: &mut Vec<String>,
) -> Option<(String, Vec<String>)> {
    let manifest = dossier.get("run_manifest").and_then(Value::as_object)?;
    let version = manifest.get("allowlist_version").and_then(Value::as_str);
    let Some((version, source)) = AGENT_ALLOWLISTS
        .iter()
        .find(|(known, _)| Some(*known) == version)
    else {
        errors.push(
            "/dossier/run_manifest/allowlist_version: no known source allowlist version".to_owned(),
        );
        return None;
    };
    let allowlist: Value = serde_json::from_str(source).expect("pinned allowlist is valid JSON");
    let country = dossier
        .get("place")
        .and_then(Value::as_object)
        .and_then(|place| place.get("country_code"))
        .and_then(Value::as_str);
    if allowlist.get("country_code").and_then(Value::as_str) != country {
        errors.push(
            "/dossier/run_manifest/allowlist_version: allowlist belongs to another country"
                .to_owned(),
        );
    }
    let domains = allowlist
        .get("domains")
        .and_then(Value::as_array)
        .map(|domains| {
            domains
                .iter()
                .filter_map(Value::as_str)
                .map(|domain| {
                    domain
                        .strip_suffix('.')
                        .unwrap_or(domain)
                        .to_ascii_lowercase()
                })
                .collect()
        })
        .unwrap_or_default();
    Some(((*version).to_owned(), domains))
}

/// One host policy shared with the Python and TypeScript validators: read the host as
/// written, refuse non-ASCII, userinfo, empty or invalid ports and empty labels, lower-case
/// it, and strip exactly one trailing root dot. Punycode (xn--) labels pass as ASCII labels.
fn canonical_locator_host(locator: &str) -> std::result::Result<String, String> {
    let scheme_len = ["http://", "https://"]
        .iter()
        .find(|scheme| {
            locator
                .get(..scheme.len())
                .is_some_and(|prefix| prefix.eq_ignore_ascii_case(scheme))
        })
        .map(|scheme| scheme.len())
        .ok_or_else(|| "source URL must use http or https".to_owned())?;
    let rest = &locator[scheme_len..];
    let authority = &rest[..rest.find(['/', '?', '#']).unwrap_or(rest.len())];
    if authority.contains('@') {
        return Err("source URL must not carry user information".to_owned());
    }
    let (host, port) = match authority.split_once(':') {
        Some((host, port)) => (host, Some(port)),
        None => (authority, None),
    };
    if let Some(port) = port {
        let valid = (1..=5).contains(&port.len())
            && port.bytes().all(|byte| byte.is_ascii_digit())
            && port
                .parse::<u32>()
                .is_ok_and(|number| (1..=65_535).contains(&number));
        if !valid {
            return Err("source URL port must be a number from 1 to 65535".to_owned());
        }
    }
    let invalid = || "source URL host must be an ASCII DNS name".to_owned();
    if !host.is_ascii() {
        return Err(invalid());
    }
    let lower = host.to_ascii_lowercase();
    let host = lower.strip_suffix('.').unwrap_or(&lower);
    let label_ok = |label: &str| {
        let bytes = label.as_bytes();
        (1..=63).contains(&bytes.len())
            && bytes
                .iter()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || *byte == b'-')
            && bytes[0] != b'-'
            && bytes[bytes.len() - 1] != b'-'
    };
    if host.is_empty() || host.len() > 253 || !host.split('.').all(label_ok) {
        return Err(invalid());
    }
    Ok(host.to_owned())
}

/// An allowlisted domain covers itself and its subdomains, never a lookalike suffix.
fn host_allowed(host: &str, domains: &[String]) -> bool {
    domains
        .iter()
        .any(|domain| host == domain || host.ends_with(&format!(".{domain}")))
}

fn agent_run_model_allowed(backend: Option<&str>, model: Option<&str>) -> bool {
    matches!(
        (backend, model),
        (Some("claude"), Some("sonnet")) | (Some("codex"), Some("gpt-5.6-luna"))
    )
}

fn validate_run_times(run: &serde_json::Map<String, Value>, path: &str, errors: &mut Vec<String>) {
    let start = run.get("started_at").and_then(Value::as_str);
    let end = run.get("ended_at").and_then(Value::as_str);
    let (Some(start), Some(end)) = (start, end) else {
        return;
    };
    let start_time = match DateTime::parse_from_rfc3339(start) {
        Ok(value) => value,
        Err(_) => {
            errors.push(format!("{path}/started_at: must be an ISO-8601 timestamp"));
            return;
        }
    };
    let end_time = match DateTime::parse_from_rfc3339(end) {
        Ok(value) => value,
        Err(_) => {
            errors.push(format!("{path}/ended_at: must be an ISO-8601 timestamp"));
            return;
        }
    };
    if end_time < start_time {
        errors.push(format!("{path}: ended_at precedes started_at"));
    }
}

fn validate_claim_dates(
    claim: &serde_json::Map<String, Value>,
    path: &str,
    errors: &mut Vec<String>,
) {
    let start = claim.get("date_start");
    let end = claim.get("date_end");
    validate_partial_date(start, &format!("{path}/date_start"), errors);
    validate_partial_date(end, &format!("{path}/date_end"), errors);
    let precision = claim.get("date_precision").and_then(Value::as_str);
    if let Some(precision) = precision {
        for (field, date) in [("date_start", start), ("date_end", end)] {
            let Some(date) = date.and_then(Value::as_str) else {
                continue;
            };
            let expected = match date.len() {
                4 => "year",
                7 => "month",
                10 => "day",
                _ => continue,
            };
            if matches!(precision, "year" | "month" | "day") && precision != expected {
                errors.push(format!(
                    "{path}/{field}: precision {precision:?} does not match {date:?}"
                ));
            }
        }
    }
    if let (Some(start), Some(end)) = (start.and_then(Value::as_str), end.and_then(Value::as_str))
        && let (Some(start), Some(end)) = (parse_partial_date(start), parse_partial_date(end))
        && start.lower > end.upper
    {
        errors.push(format!("{path}: date_start is after date_end"));
    }
    if end.and_then(Value::as_str).is_some() && start.and_then(Value::as_str).is_none() {
        errors.push(format!("{path}/date_end: end bound requires date_start"));
    }
}

fn validate_partial_date(value: Option<&Value>, path: &str, errors: &mut Vec<String>) {
    let Some(value) = value else { return };
    let Some(value) = value.as_str() else { return };
    if parse_partial_date(value).is_none() {
        errors.push(format!("{path}: invalid calendar partial date {value:?}"));
    }
}

struct ScreenedString {
    path: String,
    norm: String,
    text: String,
    is_key: bool,
}

/// A whole lowercase 40- or 64-digit hex digest, as a designated hash field holds.
fn is_digest(text: &str) -> bool {
    matches!(text.len(), 40 | 64)
        && text
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

/// Any 40- or 64-digit hex token in text: maximal runs of ASCII letters and digits, any case.
/// Mirrors lib.py hash_token_spans and agentIntake.ts hasHashToken.
fn has_hash_token(text: &str) -> bool {
    text.split(|character: char| !character.is_ascii_alphanumeric())
        .any(|token| {
            matches!(token.len(), 40 | 64) && token.bytes().all(|byte| byte.is_ascii_hexdigit())
        })
}

/// An opaque positional reference to an undeclared object key: its index among the object's
/// keys in code-point order, as lib.py key_ref and agentIntake.ts keyRef order them.
fn key_ref(map: &serde_json::Map<String, Value>, key: &str) -> String {
    let mut keys: Vec<&String> = map.keys().collect();
    keys.sort();
    let index = keys
        .iter()
        .position(|candidate| *candidate == key)
        .unwrap_or(0);
    format!("<key#{index}>")
}

/// Every string value and every object key the schema does not declare, whatever the schema
/// says about the value: enum, const and pattern exempt nothing. `norm` is the path with every
/// array index written as []. Mirrors convex/lib/agentIntake.ts walkScreened and lib.py
/// _walk_screened.
fn screened_strings(
    value: &Value,
    schema: &Value,
    root: &Value,
    path: &str,
    norm: &str,
    found: &mut Vec<ScreenedString>,
) {
    static NULL: Value = Value::Null;
    let mut schema = schema;
    while let Some(reference) = schema
        .get("$ref")
        .and_then(Value::as_str)
        .filter(|reference| reference.starts_with("#/"))
    {
        let mut target = root;
        for part in reference[2..].split('/') {
            target = target.get(part).unwrap_or(&NULL);
        }
        schema = target;
    }
    let join = |base: &str, key: &str| {
        if base.is_empty() {
            key.to_owned()
        } else {
            format!("{base}.{key}")
        }
    };
    match value {
        Value::String(text) => found.push(ScreenedString {
            path: path.to_owned(),
            norm: norm.to_owned(),
            text: text.clone(),
            is_key: false,
        }),
        Value::Array(items) => {
            let item_schema = schema.get("items").unwrap_or(&NULL);
            for (index, item) in items.iter().enumerate() {
                screened_strings(
                    item,
                    item_schema,
                    root,
                    &format!("{path}[{index}]"),
                    &format!("{norm}[]"),
                    found,
                );
            }
        }
        Value::Object(map) => {
            let properties = schema.get("properties");
            for (key, child) in map {
                let declared = properties.and_then(|properties| properties.get(key));
                // an undeclared key is named by position, never copied into a path
                let label = if declared.is_some() {
                    key.clone()
                } else {
                    key_ref(map, key)
                };
                let (child_path, child_norm) = (join(path, &label), join(norm, &label));
                match declared {
                    Some(child_schema) => {
                        screened_strings(child, child_schema, root, &child_path, &child_norm, found)
                    }
                    None => {
                        found.push(ScreenedString {
                            path: format!("{child_path} (key)"),
                            norm: child_norm.clone(),
                            text: key.clone(),
                            is_key: true,
                        });
                        screened_strings(child, &NULL, root, &child_path, &child_norm, found);
                    }
                }
            }
        }
        _ => {}
    }
}

fn contains_personal_details(text: &str) -> bool {
    contains_email(text) || contains_nz_phone(text) || contains_honorific_name(text)
}

fn rule_normal_form(text: &str) -> String {
    let mut out = String::new();
    for character in text.chars() {
        let code = character as u32;
        let whitespace = (9..=13).contains(&code)
            || matches!(
                code,
                0x20 | 0x85 | 0xA0 | 0x1680 | 0x2028 | 0x2029 | 0x202F | 0x205F | 0x3000
            )
            || (0x2000..=0x200A).contains(&code);
        if whitespace {
            if !out.is_empty() && !out.ends_with(' ') {
                out.push(' ');
            }
        } else if matches!(code, 0x2018 | 0x2019) {
            out.push('\'');
        } else if character.is_ascii_uppercase() {
            out.push(character.to_ascii_lowercase());
        } else {
            out.push(character);
        }
    }
    out.trim_matches(' ').to_owned()
}

/// Unicode case folding as far as it can yield an ASCII letter: the policy's explicit table, else
/// the code point's own lower case (lib.py `case_fold`).
fn case_fold(text: &str) -> String {
    static TABLE: std::sync::OnceLock<BTreeMap<char, String>> = std::sync::OnceLock::new();
    let table = TABLE.get_or_init(|| {
        let policy: Value =
            serde_json::from_str(SCREEN_POLICY).expect("screen policy is valid JSON");
        policy["cited_name_rules"]["public_source_cited.v1"]["recurrence_case_fold"]
            .as_object()
            .into_iter()
            .flatten()
            .filter_map(|(key, value)| {
                let mut chars = key.chars();
                let character = chars.next()?;
                if chars.next().is_some() {
                    return None;
                }
                Some((character, value.as_str()?.to_owned()))
            })
            .collect()
    });
    let mut out = String::new();
    for character in text.chars() {
        match table.get(&character) {
            Some(folded) => out.push_str(folded),
            None => out.extend(character.to_lowercase()),
        }
    }
    out
}

/// The ASCII letters of the text after NFKD and case folding, everything else dropped, so hyphen,
/// apostrophe, space, width and diacritic variants of an admitted name still recur (lib.py
/// `recurrence_skeleton`).
fn recurrence_skeleton(text: &str) -> String {
    let decomposed = icu_normalizer::DecomposingNormalizerBorrowed::new_nfkd().normalize(text);
    case_fold(&decomposed)
        .chars()
        .filter(char::is_ascii_lowercase)
        .collect()
}

/// Whether an admitted name, or its form without the title, recurs anywhere in the text.
fn recurs(text: &str, keys: &BTreeSet<String>) -> bool {
    let skeleton = recurrence_skeleton(text);
    admitted_known_keys(keys).iter().any(|key| {
        let form = recurrence_skeleton(key);
        !form.is_empty() && skeleton.contains(&form)
    })
}

fn rule_whitespace(character: char) -> bool {
    let code = character as u32;
    (9..=13).contains(&code)
        || matches!(
            code,
            0x20 | 0x85 | 0xA0 | 0x1680 | 0x2028 | 0x2029 | 0x202F | 0x205F | 0x3000
        )
        || (0x2000..=0x200A).contains(&code)
}

fn name_key(text: &str) -> String {
    text.chars()
        .map(|c| {
            if c.is_ascii_uppercase() {
                c.to_ascii_lowercase()
            } else {
                c
            }
        })
        .collect()
}

/// The cited-name rule of the screen policy, parsed once.
fn cited_name_rule() -> &'static Value {
    static RULE: std::sync::OnceLock<Value> = std::sync::OnceLock::new();
    RULE.get_or_init(|| {
        let policy: Value =
            serde_json::from_str(SCREEN_POLICY).expect("screen policy is valid JSON");
        policy["cited_name_rules"]["public_source_cited.v1"].clone()
    })
}

/// The quotation carries the same whole name: a complete parsed occurrence with an equal key
/// (lib.py `quote_contains_name`).
fn quote_contains_name(quote: &str, key: &str) -> bool {
    parsed_names(quote, cited_name_rule())
        .iter()
        .any(|name| name.key == key)
}

fn detector_whitespace(character: char) -> bool {
    rule_whitespace(character) || character == '\u{feff}'
}

fn name_char(character: char) -> bool {
    character.is_ascii_alphabetic() || matches!(character, '\'' | '-')
}

fn explicit_title_hits(text: &str, rule: &Value) -> Vec<(usize, usize, String)> {
    let chars: Vec<char> = text.chars().collect();
    let mut titles: Vec<&str> = rule["stop_titles"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    titles.sort_by_key(|title| std::cmp::Reverse(title.chars().count()));
    let mut hits = Vec::new();
    for start in 0..chars.len() {
        if start > 0 && (chars[start - 1].is_ascii_alphanumeric() || chars[start - 1] == '_') {
            continue;
        }
        for title in &titles {
            let title_chars: Vec<char> = title.chars().collect();
            if !chars[start..].starts_with(&title_chars) {
                continue;
            }
            let mut pos = start + title_chars.len();
            if chars.get(pos) == Some(&'.') {
                pos += 1;
            }
            if !chars.get(pos).is_some_and(|c| detector_whitespace(*c)) {
                continue;
            }
            while chars.get(pos).is_some_and(|c| detector_whitespace(*c)) {
                pos += 1;
            }
            if !chars.get(pos).is_some_and(char::is_ascii_uppercase) {
                continue;
            }
            while chars.get(pos).is_some_and(|c| name_char(*c)) {
                pos += 1;
            }
            hits.push((start, pos, chars[start..pos].iter().collect()));
            break;
        }
    }
    hits
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct ParsedName {
    start: usize,
    end: usize,
    text: String,
    key: String,
    bare: String,
    bare_key: String,
}

#[cfg(test)]
fn parse_name(text: &str, start: usize, rule: &Value) -> Option<ParsedName> {
    let chars: Vec<char> = text.chars().collect();
    parse_name_at(&chars, start, rule)
}

/// The admissible-name parser over a code-point slice, so a scan of every position does not
/// re-collect the string.
fn parse_name_at(chars: &[char], start: usize, rule: &Value) -> Option<ParsedName> {
    if start >= chars.len() || (start > 0 && !" \t\n\r(\"".contains(chars[start - 1])) {
        return None;
    }
    let mut titles: Vec<&str> = rule["honorifics"]
        .as_array()?
        .iter()
        .filter_map(Value::as_str)
        .collect();
    titles.sort_by_key(|title| std::cmp::Reverse(title.chars().count()));
    let title = titles
        .into_iter()
        .find(|title| chars[start..].starts_with(&title.chars().collect::<Vec<_>>()))?;
    let mut pos = start + title.chars().count();
    if chars.get(pos) == Some(&'.') {
        pos += 1;
    }
    if chars.get(pos) != Some(&' ') {
        return None;
    }
    pos += 1;
    let mut tokens = Vec::new();
    let token_at = |at: usize| -> Option<(String, usize)> {
        let mut end = at;
        while chars.get(end).is_some_and(|c| name_char(*c)) {
            end += 1;
        }
        let token: String = chars.get(at..end)?.iter().collect();
        if token.chars().count() < 2
            || !token.chars().next()?.is_ascii_uppercase()
            || rule["stop_titles"]
                .as_array()?
                .iter()
                .any(|v| v.as_str() == Some(&token))
        {
            return None;
        }
        Some((token, end))
    };
    while tokens.len() < 3 {
        let Some((token, end)) = token_at(pos) else {
            break;
        };
        tokens.push(token);
        pos = end;
        if tokens.len() == 3 || chars.get(pos) != Some(&' ') || token_at(pos + 1).is_none() {
            break;
        }
        pos += 1;
    }
    if tokens.is_empty()
        || tokens.join(" ").chars().count() < 3
        || (tokens.len() == 3 && chars.get(pos) == Some(&' ') && token_at(pos + 1).is_some())
    {
        return None;
    }
    if !name_ends_at(chars, pos) {
        return None;
    }
    let value: String = chars[start..pos].iter().collect();
    let bare = tokens.join(" ");
    Some(ParsedName {
        start,
        end: pos,
        key: name_key(&value),
        text: value,
        bare_key: name_key(&bare),
        bare,
    })
}

/// An admissible name ends at the end of the text, or at a run of `. , ; : ! ? ) "` followed by the
/// end of the text, or by whitespace and then an ASCII character other than a capital letter or the
/// start of a title; anything else after it makes the whole name inadmissible, so no prefix of a
/// longer name is admitted (lib.py `_name_ends_at`).
fn name_ends_at(chars: &[char], mut pos: usize) -> bool {
    let punctuation = |c: &char| ".,;:!?)\"".contains(*c);
    let Some(first) = chars.get(pos) else {
        return true;
    };
    if !punctuation(first) {
        return false;
    }
    while chars.get(pos).is_some_and(punctuation) {
        pos += 1;
    }
    let Some(&after) = chars.get(pos) else {
        return true;
    };
    if !detector_whitespace(after) {
        return false;
    }
    while chars.get(pos).is_some_and(|c| detector_whitespace(*c)) {
        pos += 1;
    }
    let Some(&next) = chars.get(pos) else {
        return true;
    };
    if next.is_ascii_uppercase() {
        let mut end = pos;
        while chars.get(end).is_some_and(|c| name_char(*c)) {
            end += 1;
        }
        let token: String = chars[pos..end].iter().collect();
        return cited_name_rule()["stop_titles"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|title| title.as_str() == Some(token.as_str()));
    }
    next.is_ascii()
}

fn parsed_names(text: &str, rule: &Value) -> Vec<ParsedName> {
    let chars: Vec<char> = text.chars().collect();
    (0..chars.len())
        .filter_map(|at| parse_name_at(&chars, at, rule))
        .collect()
}

fn admitted_known_keys(admitted: &BTreeSet<String>) -> BTreeSet<String> {
    let mut keys = admitted.clone();
    for key in admitted {
        if let Some((_, bare)) = key.split_once(' ') {
            keys.insert(bare.to_owned());
        }
    }
    keys
}

fn honorific_name_pattern() -> &'static regex::Regex {
    static PATTERN: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    PATTERN.get_or_init(|| regex::Regex::new(
        r"\b(?:Rev(?:'d|erend|d)?\.?|Fr\.?|Father|Pastor|Vicar|Archdeacon|Bishop|Canon|Dean|Mr|Mrs|Ms|Dr)\s+(?:[A-Z][a-zA-Z'\-]+\s?){1,3}"
    ).expect("valid honorific pattern"))
}

#[cfg(test)]
fn clergy_match(
    text: &str,
    hit: &regex::Match<'_>,
    rule: &Value,
) -> Option<(usize, usize, String)> {
    let start = text[..hit.start()].chars().count();
    let name = parse_name(text, start, rule)?;
    let mut end = start + hit.as_str().chars().count();
    let chars: Vec<char> = text.chars().collect();
    while end > start && rule_whitespace(chars[end - 1]) {
        end -= 1;
    }
    (name.end == end).then_some((name.start, name.end, name.text))
}

fn covered_claim_names(
    claim: &Value,
    domains: Option<&[String]>,
    rule: &Value,
) -> BTreeSet<String> {
    let mut covered = BTreeSet::new();
    let Some(quote) = claim.get("quoted_support").and_then(Value::as_str) else {
        return covered;
    };
    let quote_form = rule_normal_form(quote);
    if quote_form.is_empty() {
        return covered;
    }
    let Some(locator) = claim
        .get("source")
        .and_then(|source| source.get("locator"))
        .and_then(Value::as_str)
    else {
        return covered;
    };
    let Some(domains) = domains else {
        return covered;
    };
    if validate_source_locator(locator).is_err()
        || !canonical_locator_host(locator).is_ok_and(|host| host_allowed(&host, domains))
    {
        return covered;
    }
    if let Some(fields) = rule["claim_fields"].as_array() {
        for field in fields.iter().filter_map(Value::as_str) {
            let mut node = Some(claim);
            for part in field.split('.') {
                node = node.and_then(|value| value.get(part));
            }
            if let Some(text) = node.and_then(Value::as_str) {
                for name in parsed_names(text, rule) {
                    if quote_contains_name(quote, &name.key) {
                        covered.insert(name.key);
                    }
                }
            }
        }
    }
    covered
}

#[derive(Default)]
struct NameAdmission {
    keys: BTreeSet<String>,
    spans: BTreeMap<String, Vec<(usize, usize)>>,
}

fn mask_declared_spans(text: &str, path: &str, admission: &NameAdmission) -> String {
    let mut chars: Vec<char> = text.chars().collect();
    let path = path.strip_prefix("dossier.").unwrap_or(path);
    if let Some(spans) = admission.spans.get(path) {
        for &(start, end) in spans {
            chars[start..end].fill(' ');
        }
    }
    chars.iter().collect()
}

fn cited_name_coverage(
    dossier: &serde_json::Map<String, Value>,
    domains: Option<&[String]>,
    rule: &Value,
    errors: &mut Vec<String>,
) -> NameAdmission {
    let claims = dossier.get("claims").and_then(Value::as_array);
    let mut first = BTreeMap::new();
    if let Some(claims) = claims {
        for (claim_index, claim) in claims.iter().enumerate() {
            if let Some(id) = claim.get("claim_id").and_then(Value::as_str) {
                first.entry(id).or_insert((claim_index, claim));
            }
        }
    }
    let mut admission = NameAdmission::default();
    if let Some(items) = dossier
        .get("personal_details_quarantine")
        .and_then(|q| q.get("items"))
        .and_then(Value::as_array)
    {
        for (index, item) in items.iter().enumerate() {
            if item.get("admitted_by_rule").is_none() {
                if ["field", "start", "end"]
                    .iter()
                    .any(|field| item.get(field).is_some())
                {
                    errors.push(format!(
                        "/dossier/personal_details_quarantine/items/{index}: span requires a rule"
                    ));
                }
                continue;
            }
            let claim = item
                .get("context_claim_id")
                .and_then(Value::as_str)
                .and_then(|id| first.get(id))
                .copied();
            let claim_index = claim.map(|(index, _)| index);
            let claim = claim.map(|(_, claim)| claim);
            let field = item.get("field").and_then(Value::as_str);
            let node = claim
                .and_then(|claim| {
                    field.and_then(|field| {
                        if !matches!(
                            field,
                            "value" | "quoted_support" | "note" | "source.source_name"
                        ) {
                            return None;
                        }
                        field
                            .split('.')
                            .try_fold(claim, |node, part| node.get(part))
                    })
                })
                .and_then(Value::as_str);
            let quote = claim
                .and_then(|claim| claim.get("quoted_support"))
                .and_then(Value::as_str);
            let locator = claim
                .and_then(|claim| claim.get("source"))
                .and_then(|source| source.get("locator"))
                .and_then(Value::as_str);
            let valid_locator = locator.zip(domains).is_some_and(|(locator, domains)| {
                validate_source_locator(locator).is_ok()
                    && canonical_locator_host(locator)
                        .is_ok_and(|host| host_allowed(&host, domains))
            });
            let span = item
                .get("start")
                .and_then(Value::as_u64)
                .zip(item.get("end").and_then(Value::as_u64));
            let matched = node.zip(span).and_then(|(node, (start, end))| {
                if start >= end || end > node.chars().count() as u64 {
                    return None;
                }
                parsed_names(node, rule)
                    .into_iter()
                    .find(|name| name.start as u64 == start && name.end as u64 == end)
            });
            if item.get("admitted_by_rule").and_then(Value::as_str)
                != Some("public_source_cited.v1")
                || item.get("kind").and_then(Value::as_str) != Some("person_name")
                || !valid_locator
                || quote.is_none_or(|quote| rule_normal_form(quote).is_empty())
                || !matched
                    .as_ref()
                    .zip(quote)
                    .is_some_and(|(value, quote)| quote_contains_name(quote, &value.key))
                || !claim.zip(matched.as_ref()).is_some_and(|(claim, value)| {
                    covered_claim_names(claim, domains, rule).contains(&value.key)
                })
            {
                errors.push(format!("/dossier/personal_details_quarantine/items/{index}/admitted_by_rule: rule public_source_cited.v1 does not cover its claim"));
            } else {
                let matched = matched.unwrap();
                admission.keys.insert(matched.key);
                let path = format!("claims[{}].{}", claim_index.unwrap(), field.unwrap());
                admission
                    .spans
                    .entry(path)
                    .or_default()
                    .push((matched.start, matched.end));
            }
        }
    }
    admission
}

fn contains_unadmitted_detail(
    text: &str,
    admission: &NameAdmission,
    rule: &Value,
    path: &str,
) -> bool {
    let checked = mask_declared_spans(text, path, admission);
    // with no admitted names this is exactly main's detector; a record carrying valid cited-name
    // rule items also gets the explicit title search and the refusal of admitted-name recurrences
    contains_personal_details(&checked)
        || (!admission.keys.is_empty()
            && (!explicit_title_hits(&checked, rule).is_empty()
                || recurs(&checked, &admission.keys)))
}

/// Email addresses, with the pattern lib.py `_EMAIL` and agentIntake.ts use, so a trailing
/// full stop or bracket does not hide an address from one validator alone.
fn contains_email(text: &str) -> bool {
    static EMAIL: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
            .expect("valid email expression")
    });
    EMAIL.is_match(text)
}

// detect the same NZ phone forms as the Python and TypeScript intake gates.
fn contains_nz_phone(text: &str) -> bool {
    static PHONE: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r"(?:\+64|\b0)[\s-]?[0-9]{1,2}[\s-]?[0-9]{3,4}[\s-]?[0-9]{3,5}\b")
            .expect("valid phone expression")
    });
    PHONE.is_match(text)
}

/// Honorific-led names, with the pattern lib.py `_HONORIFIC_NAME` and agentIntake.ts use,
/// so the three validators agree on forms such as "Rev'd".
fn contains_honorific_name(text: &str) -> bool {
    honorific_name_pattern().is_match(text)
}

#[derive(Clone, Copy)]
struct ParsedPartialDate {
    lower: NaiveDate,
    upper: NaiveDate,
}

fn parse_partial_date(value: &str) -> Option<ParsedPartialDate> {
    let parts: Vec<_> = value.split('-').collect();
    if !matches!(parts.len(), 1..=3) || parts.iter().any(|part| part.is_empty()) {
        return None;
    }
    if parts[0].len() != 4 || !parts[0].chars().all(|character| character.is_ascii_digit()) {
        return None;
    }
    let year = parts[0].parse::<i32>().ok()?;
    if year < 1 {
        return None;
    }
    let month = match parts.get(1) {
        None => None,
        Some(part) if part.len() == 2 && part.chars().all(|c| c.is_ascii_digit()) => {
            Some(part.parse::<u32>().ok()?)
        }
        Some(_) => return None,
    };
    let day = match parts.get(2) {
        None => None,
        Some(part) if part.len() == 2 && part.chars().all(|c| c.is_ascii_digit()) => {
            Some(part.parse::<u32>().ok()?)
        }
        Some(_) => return None,
    };
    let month = month.unwrap_or(1);
    let lower = NaiveDate::from_ymd_opt(year, month, day.unwrap_or(1))?;
    let upper = match (day, parts.len()) {
        (Some(_), _) => lower,
        (None, 2) => {
            let next = if month == 12 {
                NaiveDate::from_ymd_opt(year.checked_add(1)?, 1, 1)?
            } else {
                NaiveDate::from_ymd_opt(year, month + 1, 1)?
            };
            next.pred_opt()?
        }
        (None, 1) => NaiveDate::from_ymd_opt(year, 12, 31)?,
        _ => return None,
    };
    Some(ParsedPartialDate { lower, upper })
}

fn validate_source_locator(locator: &str) -> std::result::Result<(), String> {
    if locator
        .chars()
        .any(|character| character.is_control() || character.is_whitespace() || character == '\\')
    {
        return Err("URL contains a control character or backslash".to_owned());
    }
    let lower = locator.to_ascii_lowercase();
    let (scheme, rest) = if let Some(rest) = lower.strip_prefix("http://") {
        ("http", rest)
    } else if let Some(rest) = lower.strip_prefix("https://") {
        ("https", rest)
    } else {
        return Err("source locator must be a public http(s) URL".to_owned());
    };
    let _ = scheme;
    let authority_end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let authority = &locator[scheme.len() + 3..scheme.len() + 3 + authority_end];
    if authority.is_empty() || authority.contains('@') || authority.contains('%') {
        return Err("URL authority must have no credentials or percent-encoded host".to_owned());
    }
    if authority
        .chars()
        .any(|character| character.is_whitespace() || character == '\\')
    {
        return Err("URL authority contains invalid whitespace or backslash".to_owned());
    }
    let host = if authority.starts_with('[') {
        let close = authority
            .find(']')
            .ok_or_else(|| "invalid bracketed IPv6 host".to_owned())?;
        if !authority[close + 1..].is_empty() {
            let port = authority[close + 1..]
                .strip_prefix(':')
                .ok_or_else(|| "invalid IPv6 port".to_owned())?;
            validate_port(port)?;
        }
        return Err("IP literal hosts are not allowed; use a DNS hostname".to_owned());
    } else {
        if authority.matches(':').count() > 1 {
            return Err("IPv6 hosts must be bracketed".to_owned());
        }
        let host = authority.split_once(':').map_or(authority, |(host, port)| {
            if validate_port(port).is_err() {
                ""
            } else {
                host
            }
        });
        if host.is_empty() {
            return Err("invalid host or port".to_owned());
        }
        let host_lower = host.to_ascii_lowercase();
        let host_check = host_lower.trim_end_matches('.');
        if host_check == "localhost"
            || host_check.ends_with(".localhost")
            || host_check.ends_with(".local")
            || host_check.ends_with(".internal")
        {
            return Err("private or loopback host is not allowed".to_owned());
        }
        if host_check.parse::<IpAddr>().is_ok() || parse_numeric_ipv4(host_check) {
            return Err("IP literal hosts are not allowed; use a DNS hostname".to_owned());
        }
        host.to_owned()
    };
    if host.is_empty() {
        return Err("empty host".to_owned());
    }
    Ok(())
}

fn validate_port(port: &str) -> std::result::Result<(), String> {
    let number = port.parse::<u16>().map_err(|_| "invalid port".to_owned())?;
    if number == 0 {
        return Err("port zero is not allowed".to_owned());
    }
    Ok(())
}

fn parse_numeric_ipv4(host: &str) -> bool {
    let parts: Vec<_> = host.split('.').collect();
    if parts.len() == 1 && (host.chars().all(|c| c.is_ascii_digit()) || host.starts_with("0x")) {
        return parse_numeric_component(host).is_some();
    }
    if !(1..=4).contains(&parts.len()) || parts.iter().any(|part| part.is_empty()) {
        return false;
    }
    let values: Vec<u32> = parts
        .iter()
        .map(|part| parse_numeric_component(part))
        .collect::<Option<_>>()
        .unwrap_or_default();
    if values.len() != parts.len() {
        return false;
    }
    let valid_parts = match values.len() {
        1 => true,
        2 => values[0] <= u8::MAX as u32 && values[1] <= 0x00ff_ffff,
        3 => {
            values[0] <= u8::MAX as u32
                && values[1] <= u8::MAX as u32
                && values[2] <= u16::MAX as u32
        }
        4 => values.iter().all(|value| *value <= u8::MAX as u32),
        _ => false,
    };
    if !valid_parts {
        return false;
    }
    true
}

fn parse_numeric_component(value: &str) -> Option<u32> {
    if let Some(value) = value.strip_prefix("0x") {
        u32::from_str_radix(value, 16).ok()
    } else if value.starts_with('0') && value.len() > 1 {
        u32::from_str_radix(&value[1..], 8).ok()
    } else {
        value.parse::<u32>().ok()
    }
}

// reject decoded C0 controls in strings and keys, allowing JSON prose whitespace.
fn reject_json_controls<E: de::Error>(value: &str) -> std::result::Result<(), E> {
    if value
        .chars()
        .any(|c| c < ' ' && !matches!(c, '\n' | '\r' | '\t'))
    {
        return Err(E::custom("control character in JSON text"));
    }
    Ok(())
}

// escape control characters before emitting validation errors to an operator terminal.
fn terminal_safe(value: &str) -> String {
    value
        .chars()
        .flat_map(|c| {
            if c.is_control() {
                c.escape_default().collect::<Vec<_>>()
            } else {
                vec![c]
            }
        })
        .collect()
}

struct StrictJsonSeed {
    depth: usize,
}

impl<'de> DeserializeSeed<'de> for StrictJsonSeed {
    type Value = Value;

    fn deserialize<D>(self, deserializer: D) -> std::result::Result<Self::Value, D::Error>
    where
        D: Deserializer<'de>,
    {
        if self.depth > AGENT_REVIEW_MAX_DEPTH {
            return Err(de::Error::custom(format!(
                "JSON nesting exceeds depth {}",
                AGENT_REVIEW_MAX_DEPTH
            )));
        }
        deserializer.deserialize_any(StrictJsonVisitor { depth: self.depth })
    }
}

struct StrictJsonVisitor {
    depth: usize,
}

impl<'de> Visitor<'de> for StrictJsonVisitor {
    type Value = Value;

    fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("a JSON value")
    }

    fn visit_bool<E>(self, value: bool) -> std::result::Result<Self::Value, E>
    where
        E: de::Error,
    {
        Ok(Value::Bool(value))
    }

    fn visit_i64<E>(self, value: i64) -> std::result::Result<Self::Value, E>
    where
        E: de::Error,
    {
        Ok(Value::Number(value.into()))
    }

    fn visit_u64<E>(self, value: u64) -> std::result::Result<Self::Value, E>
    where
        E: de::Error,
    {
        Ok(Value::Number(value.into()))
    }

    fn visit_f64<E>(self, value: f64) -> std::result::Result<Self::Value, E>
    where
        E: de::Error,
    {
        if !value.is_finite() {
            return Err(de::Error::custom("non-finite JSON number is not allowed"));
        }
        let number = serde_json::Number::from_f64(value)
            .ok_or_else(|| de::Error::custom("invalid JSON number"))?;
        Ok(Value::Number(number))
    }

    fn visit_i128<E>(self, value: i128) -> std::result::Result<Self::Value, E>
    where
        E: de::Error,
    {
        let number = serde_json::Number::from_i128(value)
            .ok_or_else(|| de::Error::custom("JSON integer is out of range"))?;
        Ok(Value::Number(number))
    }

    fn visit_u128<E>(self, value: u128) -> std::result::Result<Self::Value, E>
    where
        E: de::Error,
    {
        let number = serde_json::Number::from_u128(value)
            .ok_or_else(|| de::Error::custom("JSON integer is out of range"))?;
        Ok(Value::Number(number))
    }

    fn visit_str<E>(self, value: &str) -> std::result::Result<Self::Value, E>
    where
        E: de::Error,
    {
        reject_json_controls::<E>(value)?;
        Ok(Value::String(value.to_owned()))
    }

    fn visit_string<E>(self, value: String) -> std::result::Result<Self::Value, E>
    where
        E: de::Error,
    {
        reject_json_controls::<E>(&value)?;
        Ok(Value::String(value))
    }

    fn visit_none<E>(self) -> std::result::Result<Self::Value, E>
    where
        E: de::Error,
    {
        Ok(Value::Null)
    }

    fn visit_unit<E>(self) -> std::result::Result<Self::Value, E>
    where
        E: de::Error,
    {
        Ok(Value::Null)
    }

    fn visit_seq<A>(self, mut sequence: A) -> std::result::Result<Self::Value, A::Error>
    where
        A: SeqAccess<'de>,
    {
        let mut values = Vec::new();
        while let Some(value) = sequence.next_element_seed(StrictJsonSeed {
            depth: self.depth + 1,
        })? {
            values.push(value);
        }
        Ok(Value::Array(values))
    }

    fn visit_map<A>(self, mut map: A) -> std::result::Result<Self::Value, A::Error>
    where
        A: MapAccess<'de>,
    {
        let mut values = serde_json::Map::new();
        while let Some(key) = map.next_key::<String>()? {
            reject_json_controls::<A::Error>(&key)?;
            if matches!(key.as_str(), "__proto__" | "prototype" | "constructor") {
                return Err(de::Error::custom(format!(
                    "forbidden JSON object key {key:?}"
                )));
            }
            if values.contains_key(&key) {
                return Err(de::Error::custom(format!(
                    "duplicate JSON object key {key:?}"
                )));
            }
            let value = map.next_value_seed(StrictJsonSeed {
                depth: self.depth + 1,
            })?;
            values.insert(key, value);
        }
        Ok(Value::Object(values))
    }
}

fn parse_strict_json(bytes: &[u8]) -> std::result::Result<Value, String> {
    let mut deserializer = serde_json::Deserializer::from_slice(bytes);
    let value = StrictJsonSeed { depth: 0 }
        .deserialize(&mut deserializer)
        .map_err(|error| error.to_string())?;
    deserializer
        .end()
        .map_err(|error| format!("trailing JSON data: {error}"))?;
    Ok(value)
}

fn validate_input(
    input: &Path,
    format: InputFormat,
    schema_dir: &Path,
    template_dir: &Path,
    mode: ValidationMode,
) -> Result<ValidationSummary> {
    let summary = match format {
        InputFormat::Csv => validate_csv(input, template_dir)?,
        InputFormat::Json => validate_json_file(input, schema_dir, mode)?,
        InputFormat::Jsonl => validate_jsonl_file(input, schema_dir, mode)?,
        InputFormat::Auto => unreachable!("auto should have been resolved"),
    };
    Ok(summary)
}

fn stage(args: StageArgs) -> Result<StageOutcome> {
    let format = detect_format(&args.input, args.format)?;
    let validation = validate_input(
        &args.input,
        format,
        &args.schema_dir,
        &args.template_dir,
        ValidationMode::Staging,
    )?;
    if !validation.errors.is_empty() {
        return Ok(StageOutcome::Rejected(validation));
    }

    let raw_input = fs::read(&args.input)
        .with_context(|| format!("failed to read {}", args.input.display()))?;
    let input_sha256 = sha256_hex(&raw_input);
    let staged_at = Utc::now().to_rfc3339();
    let batch_id = make_batch_id(&input_sha256)?;
    let records = extract_stage_records(&args.input, format)?;
    let records_stored = records.len();
    let summary = StageSummary {
        batch_id,
        db_path: args.db.display().to_string(),
        input: args.input.display().to_string(),
        format: format.label().to_owned(),
        input_sha256,
        input_bytes: raw_input.len(),
        staged_at,
        records_checked: validation.records_checked,
        records_stored,
        warnings: validation.warnings.clone(),
    };

    write_stage_batch(&args.db, &summary, &validation, raw_input, &records)?;
    Ok(StageOutcome::Staged(summary))
}

#[derive(Debug)]
struct StagedBatch {
    batch_id: String,
    input_sha256: String,
    staged_at: String,
}

#[derive(Debug)]
struct StagedJsonRecord {
    record_index: usize,
    parsed_json: Value,
}

struct WorshipObservationDraft<'a> {
    batch: &'a StagedBatch,
    record_index: usize,
    row: &'a serde_json::Map<String, Value>,
    recorded_at: &'a str,
    target_year_affects: Vec<Value>,
    original_row_id: Option<&'a str>,
    evidence_note: Option<&'a str>,
}

fn propose(args: ProposeArgs) -> Result<Vec<Value>> {
    let conn = Connection::open(&args.db)
        .with_context(|| format!("failed to open staging database {}", args.db.display()))?;
    initialise_staging_schema(&conn)?;
    let batch = load_staged_batch(&conn, &args.batch_id)?;
    let records = load_staged_records(&conn, &args.batch_id)?;
    if records.is_empty() {
        bail!("staged batch {} has no records", args.batch_id);
    }

    let recorded_at = batch.staged_at.clone();
    let mut events = Vec::new();
    let mut warnings = Vec::new();
    for record in records {
        let mut record_events = propose_record_events(&batch, &record, &recorded_at, &mut warnings)
            .with_context(|| {
                format!(
                    "failed to propose events for record {}",
                    record.record_index
                )
            })?;
        events.append(&mut record_events);
    }
    if events.is_empty() {
        bail!(
            "staged batch {} produced no draft change events",
            args.batch_id
        );
    }

    validate_proposed_events(&events, &args.schema_dir)?;
    for warning in warnings {
        print_diagnostic_to_stderr("WARN", &warning);
    }
    Ok(events)
}

fn load_staged_batch(conn: &Connection, batch_id: &str) -> Result<StagedBatch> {
    let mut stmt = conn.prepare(
        "SELECT batch_id, input_sha256, staged_at
         FROM stage_batches
         WHERE batch_id = ?1",
    )?;
    let mut rows = stmt.query(params![batch_id])?;
    let Some(row) = rows.next()? else {
        bail!("no staged batch found for {batch_id}");
    };
    Ok(StagedBatch {
        batch_id: row.get(0)?,
        input_sha256: row.get(1)?,
        staged_at: row.get(2)?,
    })
}

fn load_staged_records(conn: &Connection, batch_id: &str) -> Result<Vec<StagedJsonRecord>> {
    let mut stmt = conn.prepare(
        "SELECT record_index, parsed_json
         FROM stage_records
         WHERE batch_id = ?1
         ORDER BY record_index",
    )?;
    let rows = stmt.query_map(params![batch_id], |row| {
        let record_index: i64 = row.get(0)?;
        let parsed_json: String = row.get(1)?;
        Ok((record_index, parsed_json))
    })?;

    let mut records = Vec::new();
    for row in rows {
        let (record_index, parsed_json) = row?;
        let parsed_json = serde_json::from_str::<Value>(&parsed_json)
            .with_context(|| format!("stage record {record_index} is not valid JSON"))?;
        records.push(StagedJsonRecord {
            record_index: record_index as usize,
            parsed_json,
        });
    }
    Ok(records)
}

fn propose_record_events(
    batch: &StagedBatch,
    record: &StagedJsonRecord,
    recorded_at: &str,
    warnings: &mut Vec<Diagnostic>,
) -> Result<Vec<Value>> {
    let row = record
        .parsed_json
        .as_object()
        .context("staged record is not a JSON object")?;
    if row.contains_key("site_observation_id") {
        Ok(vec![propose_site_observation_event(
            batch,
            record.record_index,
            row,
            recorded_at,
            warnings,
        )?])
    } else if row.contains_key("evidence_row_id") {
        Ok(
            propose_wide_evidence_event(batch, record.record_index, row, recorded_at, warnings)?
                .into_iter()
                .collect(),
        )
    } else {
        bail!(
            "unsupported staged CSV template; pow propose v1 supports site_observations.csv and site_evidence_wide.csv"
        );
    }
}

fn propose_site_observation_event(
    batch: &StagedBatch,
    record_index: usize,
    row: &serde_json::Map<String, Value>,
    recorded_at: &str,
    warnings: &mut Vec<Diagnostic>,
) -> Result<Value> {
    let target_year = required_field(row, "target_year")?;
    let target_date = target_year_to_snapshot_date(target_year)?;
    let existence_status = optional_field(row, "existence_status");
    let worship_use_status = optional_field(row, "worship_use_status");
    let target_year_status = derive_target_year_status(existence_status, worship_use_status)?;
    let confidence = optional_probability(row, "target_year_probability")?;
    let target_year_affects = vec![target_year_affect(
        &target_date,
        &target_year_status,
        worship_use_status,
        confidence,
        optional_field(row, "evidence_summary"),
        "source_observation",
        None,
    )];

    build_worship_observation_event(
        WorshipObservationDraft {
            batch,
            record_index,
            row,
            recorded_at,
            target_year_affects,
            original_row_id: optional_field(row, "site_observation_id"),
            evidence_note: optional_field(row, "evidence_summary"),
        },
        warnings,
    )
}

// the target years a wide row carries, read from its
// target_year_<yyyy>_status columns (each country has its own waves), in
// ascending order
fn wide_row_target_years(row: &serde_json::Map<String, Value>) -> Vec<String> {
    let mut years: Vec<String> = row
        .keys()
        .filter_map(|key| {
            key.strip_prefix("target_year_")
                .and_then(|rest| rest.strip_suffix("_status"))
                .filter(|year| year.len() == 4 && year.chars().all(|ch| ch.is_ascii_digit()))
                .map(str::to_owned)
        })
        .collect();
    years.sort();
    years.dedup();
    years
}

// statuses that assert nothing about worship in a year: no event is
// proposed for them (definition 0.1.7: unknown is not evidence either way)
fn is_unasserted_status(status: &str) -> bool {
    status.is_empty() || status == "not_assessed" || status == "unknown"
}

fn propose_wide_evidence_event(
    batch: &StagedBatch,
    record_index: usize,
    row: &serde_json::Map<String, Value>,
    recorded_at: &str,
    warnings: &mut Vec<Diagnostic>,
) -> Result<Option<Value>> {
    let mut target_year_affects = Vec::new();
    for year in wide_row_target_years(row) {
        let status_field = format!("target_year_{year}_status");
        let status = optional_field(row, &status_field).unwrap_or_default();
        if is_unasserted_status(status) {
            continue;
        }
        let probability_field = format!("target_year_{year}_probability");
        let evidence_field = format!("target_year_{year}_evidence");
        // the portal's basis passes through, so a bridged year is never
        // relabelled as an observation
        let basis_field = format!("target_year_{year}_basis");
        let basis = optional_field(row, &basis_field)
            .filter(|value| !value.is_empty())
            .unwrap_or("source_observation");
        let target_date = format!("{year}-09-01");
        // the gap a bridged year spans passes through with its basis
        let gap_field = format!("target_year_{year}_gap_years");
        let gap_years = match optional_field(row, &gap_field).filter(|value| !value.is_empty()) {
            None => None,
            Some(text) => Some(text.parse::<i64>().with_context(|| {
                format!("{gap_field} must be a whole number of years, not {text:?}")
            })?),
        };
        target_year_affects.push(target_year_affect(
            &target_date,
            status,
            optional_field(row, "worship_use_status"),
            optional_probability(row, &probability_field)?,
            optional_field(row, &evidence_field),
            basis,
            gap_years,
        ));
    }
    if target_year_affects.is_empty() {
        // an accepted place with no assessed year stays in the staged
        // rows; it simply has no observation to propose
        warnings.push(Diagnostic {
            record: Some(record_index),
            field: None,
            path: None,
            message: "no target year carries an assessed status (every year is not_assessed or unknown); no worship observation is proposed for this row".to_owned(),
        });
        return Ok(None);
    }

    build_worship_observation_event(
        WorshipObservationDraft {
            batch,
            record_index,
            row,
            recorded_at,
            target_year_affects,
            original_row_id: optional_field(row, "evidence_row_id"),
            evidence_note: optional_field(row, "date_evidence_summary")
                .or_else(|| optional_field(row, "source_notes")),
        },
        warnings,
    )
    .map(Some)
}

fn build_worship_observation_event(
    draft: WorshipObservationDraft<'_>,
    warnings: &mut Vec<Diagnostic>,
) -> Result<Value> {
    let WorshipObservationDraft {
        batch,
        record_index,
        row,
        recorded_at,
        target_year_affects,
        original_row_id,
        evidence_note,
    } = draft;
    if target_year_affects.is_empty() {
        bail!("target_year_affects would be empty");
    }
    // a pow-export-bundle.v2 wide row carries the place registry's site_id,
    // the unit places are counted in: two places at one map point share a
    // matched_current_site_id but not a site_id, and a candidate place has no
    // map match at all. a row without one (v1, site observations) still
    // needs its map match
    let registry_site_id = optional_field(row, "site_id");
    let matched_current_site_id = match registry_site_id {
        Some(_) => optional_field(row, "matched_current_site_id"),
        None => Some(required_field(row, "matched_current_site_id")?),
    };
    if let Some(raw_denomination) = optional_field(row, "denomination_or_tradition_raw") {
        warnings.push(Diagnostic {
            record: Some(record_index),
            field: Some("denomination_or_tradition_raw".to_owned()),
            path: None,
            message: format!(
                "raw denomination/tradition {raw_denomination:?} was not mapped; denomination_set is deferred until the taxonomy exists"
            ),
        });
    }

    let seed = format!(
        "{}:{record_index}:{PROPOSE_VERSION}:worship_function_observed",
        batch.batch_id
    );
    let event_id = deterministic_uuid(&seed);
    let client_event_id = format!(
        "{PROPOSE_VERSION}:{}:{record_index}:worship_function_observed",
        batch.batch_id
    );
    let effective_date = target_year_affects
        .first()
        .and_then(|value| value.get("target_year"))
        .and_then(Value::as_str)
        .context("target_year_affects missing target_year")?
        .to_owned();

    let mut source_ref = serde_json::Map::new();
    source_ref.insert(
        "source_ref_type".to_owned(),
        Value::String("evidence_row".to_owned()),
    );
    source_ref.insert(
        "evidence_row_id".to_owned(),
        Value::String(format!("stage_record:{}:{record_index}", batch.batch_id)),
    );
    source_ref.insert(
        "stage_batch_id".to_owned(),
        Value::String(batch.batch_id.clone()),
    );
    source_ref.insert(
        "stage_record_index".to_owned(),
        Value::Number(serde_json::Number::from(record_index as u64)),
    );
    source_ref.insert(
        "stage_input_sha256".to_owned(),
        Value::String(batch.input_sha256.clone()),
    );
    if let Some(value) = optional_field(row, "source_dataset_id") {
        source_ref.insert(
            "source_dataset_id".to_owned(),
            Value::String(value.to_owned()),
        );
    }
    if let Some(value) = optional_field(row, "source_record_id") {
        source_ref.insert(
            "source_record_id".to_owned(),
            Value::String(value.to_owned()),
        );
    }
    if let Some(value) = optional_field(row, "source_url_or_file") {
        source_ref.insert("url_or_file".to_owned(), Value::String(value.to_owned()));
    }
    if let Some(value) = optional_field(row, "site_observation_id") {
        source_ref.insert(
            "site_observation_id".to_owned(),
            Value::String(value.to_owned()),
        );
    }
    source_ref.insert(
        "licence_status".to_owned(),
        Value::String(source_licence_status(optional_field(row, "licence_flag"))),
    );
    if let Some(note) = evidence_note.or(original_row_id) {
        source_ref.insert(
            "evidence_summary".to_owned(),
            Value::String(note.to_owned()),
        );
    }

    let mut target = serde_json::Map::new();
    target.insert("target_type".to_owned(), Value::String("site".to_owned()));
    if let Some(value) = registry_site_id {
        target.insert(
            "registry_site_id".to_owned(),
            Value::String(value.to_owned()),
        );
    }
    if let Some(value) = matched_current_site_id {
        target.insert(
            "matched_current_site_id".to_owned(),
            Value::String(value.to_owned()),
        );
    }
    if let Some(value) = optional_field(row, "candidate_site_id") {
        target.insert(
            "candidate_site_id".to_owned(),
            Value::String(value.to_owned()),
        );
    }

    let mut payload = serde_json::Map::new();
    payload.insert(
        "payload_type".to_owned(),
        Value::String("worship_function_update".to_owned()),
    );
    if let Some(value) = optional_field(row, "worship_use_status") {
        payload.insert(
            "worship_use_status".to_owned(),
            Value::String(value.to_owned()),
        );
    }
    if let Some(value) = optional_field(row, "site_type") {
        payload.insert("site_type".to_owned(), Value::String(value.to_owned()));
    }
    payload.insert(
        "target_year_affects".to_owned(),
        Value::Array(target_year_affects),
    );
    if let Some(note) = evidence_note {
        payload.insert("function_note".to_owned(), Value::String(note.to_owned()));
    }

    Ok(serde_json::json!({
        "schema_version": "change-event.v1",
        "event_id": event_id,
        "client_event_id": client_event_id,
        "event_type": "worship_function_observed",
        "event_intent": "evidence_observation",
        "target": Value::Object(target),
        "effective": {
            "effective_date": effective_date,
            "date_precision": "day",
            "basis": "source_observation",
            "note": "Draft event generated from staged RA evidence by pow propose."
        },
        "recorded_at": recorded_at,
        "source_refs": [Value::Object(source_ref)],
        "review": {
            "review_status": "staged",
            "rationale": "Draft event generated from staged RA evidence."
        },
        "payload_hash": null,
        "payload": Value::Object(payload)
    }))
}

fn target_year_affect(
    target_year: &str,
    target_year_status: &str,
    worship_use_status: Option<&str>,
    confidence: Option<f64>,
    note: Option<&str>,
    basis: &str,
    gap_years: Option<i64>,
) -> Value {
    let mut object = serde_json::Map::new();
    object.insert(
        "target_year".to_owned(),
        Value::String(target_year.to_owned()),
    );
    object.insert(
        "target_year_status".to_owned(),
        Value::String(target_year_status.to_owned()),
    );
    if let Some(value) = worship_use_status {
        object.insert(
            "worship_use_status".to_owned(),
            Value::String(value.to_owned()),
        );
    }
    if let Some(value) = confidence.and_then(serde_json::Number::from_f64) {
        object.insert("confidence".to_owned(), Value::Number(value));
    }
    object.insert("basis".to_owned(), Value::String(basis.to_owned()));
    // a bridged year carries the length of the gap it spans
    if let Some(value) = gap_years {
        object.insert("gap_years".to_owned(), Value::from(value));
    }
    if let Some(value) = note {
        object.insert("note".to_owned(), Value::String(value.to_owned()));
    }
    Value::Object(object)
}

fn validate_proposed_events(events: &[Value], schema_dir: &Path) -> Result<()> {
    let validators = SchemaValidators::load(schema_dir)?;
    let mut summary = ValidationSummary::new(Path::new("pow propose"), "jsonl");
    for (index, event) in events.iter().enumerate() {
        validate_json_record(event, index + 1, &validators, &mut summary);
    }
    if !summary.errors.is_empty() {
        for diagnostic in &summary.errors {
            print_diagnostic_to_stderr("ERROR", diagnostic);
        }
        bail!("pow propose generated invalid change events");
    }
    Ok(())
}

fn required_field<'a>(row: &'a serde_json::Map<String, Value>, field: &str) -> Result<&'a str> {
    optional_field(row, field).with_context(|| format!("{field} is required for pow propose v1"))
}

fn optional_field<'a>(row: &'a serde_json::Map<String, Value>, field: &str) -> Option<&'a str> {
    row.get(field)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

fn optional_probability(row: &serde_json::Map<String, Value>, field: &str) -> Result<Option<f64>> {
    let Some(value) = optional_field(row, field) else {
        return Ok(None);
    };
    let probability = value
        .parse::<f64>()
        .with_context(|| format!("{field}={value:?} is not numeric"))?;
    if !(0.0..=1.0).contains(&probability) {
        bail!("{field}={probability} is outside 0..1");
    }
    Ok(Some(probability))
}

fn target_year_to_snapshot_date(value: &str) -> Result<String> {
    let value = value.trim();
    if value.len() == 4 && value.chars().all(|ch| ch.is_ascii_digit()) {
        return Ok(format!("{value}-09-01"));
    }
    if parse_full_date(value).is_some() {
        return Ok(value.to_owned());
    }
    bail!("{value:?} is not a valid target_year; use YYYY or YYYY-MM-DD")
}

fn derive_target_year_status(
    existence_status: Option<&str>,
    worship_use_status: Option<&str>,
) -> Result<String> {
    if matches!(existence_status, Some("absent"))
        && matches!(
            worship_use_status,
            Some("confirmed_worship" | "probable_worship")
        )
    {
        bail!("existence_status=absent conflicts with worship_use_status indicating worship");
    }
    if matches!(
        worship_use_status,
        Some("confirmed_worship" | "probable_worship")
    ) {
        return Ok("present".to_owned());
    }
    if matches!(existence_status, Some("absent"))
        || matches!(worship_use_status, Some("not_worship"))
    {
        return Ok("absent".to_owned());
    }
    Ok("uncertain".to_owned())
}

fn source_licence_status(value: Option<&str>) -> String {
    match value {
        Some("clear") => "accepted",
        Some("needs_review") => "needs_review",
        Some("restricted") => "restricted",
        _ => "unknown",
    }
    .to_owned()
}

fn deterministic_uuid(seed: &str) -> String {
    let digest = Sha256::digest(seed.as_bytes());
    let hex = bytes_to_hex(&digest);
    format!(
        "{}-{}-{}-{}-{}",
        &hex[0..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..32]
    )
}

fn detect_format(input: &Path, format: InputFormat) -> Result<InputFormat> {
    if !matches!(format, InputFormat::Auto) {
        return Ok(format);
    }
    let ext = input
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    match ext.as_str() {
        "csv" => Ok(InputFormat::Csv),
        "json" => Ok(InputFormat::Json),
        "jsonl" | "ndjson" => Ok(InputFormat::Jsonl),
        _ => bail!("cannot infer input format from extension; pass --format csv, json, or jsonl"),
    }
}

fn extract_stage_records(input: &Path, format: InputFormat) -> Result<Vec<StageRecord>> {
    match format {
        InputFormat::Csv => extract_csv_stage_records(input),
        InputFormat::Json => extract_json_stage_records(input),
        InputFormat::Jsonl => extract_jsonl_stage_records(input),
        InputFormat::Auto => unreachable!("auto should have been resolved"),
    }
}

fn extract_csv_stage_records(input: &Path) -> Result<Vec<StageRecord>> {
    let mut reader = csv::Reader::from_path(input)
        .with_context(|| format!("failed to reopen {}", input.display()))?;
    let headers = reader
        .headers()
        .with_context(|| format!("failed to read CSV headers from {}", input.display()))?
        .clone();
    let mut records = Vec::new();

    for (index, row) in reader.records().enumerate() {
        let record_index = index + 2;
        let row = row.with_context(|| format!("failed to read CSV record {record_index}"))?;
        let mut object = serde_json::Map::new();
        for (header, value) in headers.iter().zip(row.iter()) {
            object.insert(header.to_owned(), Value::String(value.to_owned()));
        }
        let parsed_json = Value::Object(object);
        let raw_record = serde_json::to_string(&parsed_json)?;
        records.push(StageRecord {
            record_index,
            record_kind: "csv_row",
            raw_record,
            parsed_json: Some(parsed_json),
        });
    }

    Ok(records)
}

fn extract_json_stage_records(input: &Path) -> Result<Vec<StageRecord>> {
    let file =
        File::open(input).with_context(|| format!("failed to reopen {}", input.display()))?;
    let value: Value = serde_json::from_reader(file)
        .with_context(|| format!("failed to parse JSON in {}", input.display()))?;

    match value {
        Value::Array(values) => values
            .into_iter()
            .enumerate()
            .map(|(index, value)| {
                let raw_record = serde_json::to_string(&value)?;
                Ok(StageRecord {
                    record_index: index + 1,
                    record_kind: "json_record",
                    raw_record,
                    parsed_json: Some(value),
                })
            })
            .collect(),
        value => {
            let raw_record = serde_json::to_string(&value)?;
            Ok(vec![StageRecord {
                record_index: 1,
                record_kind: "json_record",
                raw_record,
                parsed_json: Some(value),
            }])
        }
    }
}

fn extract_jsonl_stage_records(input: &Path) -> Result<Vec<StageRecord>> {
    let file =
        File::open(input).with_context(|| format!("failed to reopen {}", input.display()))?;
    let mut records = Vec::new();

    for (index, line) in BufReader::new(file).lines().enumerate() {
        let record_index = index + 1;
        let line = line.with_context(|| format!("failed to read line {record_index}"))?;
        if line.trim().is_empty() {
            continue;
        }
        let parsed_json = serde_json::from_str::<Value>(&line)
            .with_context(|| format!("failed to parse JSONL record {record_index}"))?;
        records.push(StageRecord {
            record_index,
            record_kind: "jsonl_line",
            raw_record: line,
            parsed_json: Some(parsed_json),
        });
    }

    Ok(records)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    bytes_to_hex(&digest)
}

fn bytes_to_hex(bytes: &[u8]) -> String {
    let mut output = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        output.push_str(&format!("{byte:02x}"));
    }
    output
}

fn make_batch_id(input_sha256: &str) -> Result<String> {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .context("system clock is before Unix epoch")?
        .as_nanos();
    Ok(format!("batch_{nanos}_{}", &input_sha256[..12]))
}

fn write_stage_batch(
    db_path: &Path,
    summary: &StageSummary,
    validation: &ValidationSummary,
    raw_input: Vec<u8>,
    records: &[StageRecord],
) -> Result<()> {
    if let Some(parent) = db_path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
    {
        fs::create_dir_all(parent)
            .with_context(|| format!("failed to create {}", parent.display()))?;
    }

    let mut conn = Connection::open(db_path)
        .with_context(|| format!("failed to open staging database {}", db_path.display()))?;
    initialise_staging_schema(&conn)?;
    let tx = conn.transaction()?;

    let validation_summary_json = serde_json::to_string(validation)?;
    tx.execute(
        "INSERT INTO stage_batches (
            batch_id, input_path, input_format, input_sha256, input_bytes,
            staged_at, records_checked, records_stored, error_count,
            warning_count, validation_summary_json, raw_input
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![
            &summary.batch_id,
            &summary.input,
            &summary.format,
            &summary.input_sha256,
            summary.input_bytes as i64,
            &summary.staged_at,
            summary.records_checked as i64,
            summary.records_stored as i64,
            validation.errors.len() as i64,
            validation.warnings.len() as i64,
            validation_summary_json,
            raw_input,
        ],
    )?;

    for record in records {
        let parsed_json = record
            .parsed_json
            .as_ref()
            .map(serde_json::to_string)
            .transpose()?;
        tx.execute(
            "INSERT INTO stage_records (
                batch_id, record_index, record_kind, raw_record, parsed_json
            ) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                &summary.batch_id,
                record.record_index as i64,
                record.record_kind,
                &record.raw_record,
                parsed_json,
            ],
        )?;
    }

    write_diagnostics(&tx, &summary.batch_id, "warning", &validation.warnings)?;
    write_diagnostics(&tx, &summary.batch_id, "error", &validation.errors)?;

    tx.commit()?;
    Ok(())
}

fn persist_proposed_batch(
    db_path: &Path,
    source_batch_id: &str,
    events: &[Value],
) -> Result<String> {
    if events.is_empty() {
        bail!("no proposed events to persist");
    }

    let mut jsonl = String::new();
    for event in events {
        jsonl.push_str(&serde_json::to_string(event)?);
        jsonl.push('\n');
    }
    let raw_input = jsonl.into_bytes();
    let input_sha256 = sha256_hex(&raw_input);
    let derived_batch_id = make_derived_batch_id(source_batch_id)?;
    let staged_at = Utc::now().to_rfc3339();

    if let Some(parent) = db_path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
    {
        fs::create_dir_all(parent)
            .with_context(|| format!("failed to create {}", parent.display()))?;
    }
    let mut conn = Connection::open(db_path)
        .with_context(|| format!("failed to open staging database {}", db_path.display()))?;
    initialise_staging_schema(&conn)?;
    let tx = conn.transaction()?;

    let validation_summary_json = serde_json::json!({
        "input": format!("<derived from {source_batch_id}>"),
        "format": "jsonl",
        "records_checked": events.len(),
        "errors": [],
        "warnings": []
    })
    .to_string();
    let synthetic_path = format!("<derived from {source_batch_id}>");

    tx.execute(
        "INSERT INTO stage_batches (
            batch_id, input_path, input_format, input_sha256, input_bytes,
            staged_at, records_checked, records_stored, error_count,
            warning_count, validation_summary_json, raw_input, parent_batch_id
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
        params![
            &derived_batch_id,
            &synthetic_path,
            "jsonl",
            &input_sha256,
            raw_input.len() as i64,
            &staged_at,
            events.len() as i64,
            events.len() as i64,
            0i64,
            0i64,
            validation_summary_json,
            raw_input,
            source_batch_id,
        ],
    )?;

    for (index, event) in events.iter().enumerate() {
        let serialised = serde_json::to_string(event)?;
        // One-based numbering: aligns derived stage records with how
        // `pow validate`/`pow stage` report record positions, so a reviewer
        // running `pow diff` sees the first event as record 1, not record 0.
        let record_index = (index + 1) as i64;
        tx.execute(
            "INSERT INTO stage_records (
                batch_id, record_index, record_kind, raw_record, parsed_json
            ) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                &derived_batch_id,
                record_index,
                "proposed_event",
                &serialised,
                Some(&serialised),
            ],
        )?;
    }

    tx.commit()?;
    Ok(derived_batch_id)
}

fn make_derived_batch_id(source_batch_id: &str) -> Result<String> {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .context("system clock is before Unix epoch")?
        .as_nanos();
    let digest = Sha256::digest(source_batch_id.as_bytes());
    let hex = bytes_to_hex(&digest);
    Ok(format!("proposed_{nanos}_{}", &hex[..12]))
}

#[derive(Clone, Debug, Serialize)]
struct DiffOutcome {
    summary: DiffSummary,
    sites: Vec<SiteChangeset>,
    target_years: BTreeMap<String, TargetYearAggregate>,
    warnings: Vec<DiffWarning>,
    source_coverage: SourceCoverage,
}

#[derive(Clone, Debug, Serialize)]
struct DiffSummary {
    batch_id: String,
    parent_batch_id: Option<String>,
    event_count: usize,
    site_count: usize,
}

#[derive(Clone, Debug, Serialize)]
struct SiteChangeset {
    site_key: String,
    site_id: Option<String>,
    matched_current_site_id: Option<String>,
    candidate_site_id: Option<String>,
    // the place registry's site_id of a v2 place: the unit places are
    // counted in
    registry_site_id: Option<String>,
    // the place's other map matches and candidate ids: aliases of one place
    #[serde(skip_serializing_if = "Vec::is_empty")]
    alias_refs: Vec<String>,
    event_count: usize,
    events: Vec<EventSummary>,
    worship_use_status: Option<Transition<String>>,
    denomination_set: Option<Transition<Vec<String>>>,
    purpose_set: Option<Transition<Vec<String>>>,
    site_type: Option<Transition<String>>,
    organisation_links_added: Vec<Value>,
    organisation_links_removed: Vec<Value>,
    geometry_changes: Vec<GeometryChange>,
    target_year_affects: Vec<TargetYearAffect>,
}

#[derive(Clone, Debug, Serialize)]
struct EventSummary {
    record_index: usize,
    event_id: String,
    event_type: String,
    recorded_at: String,
}

#[derive(Clone, Debug, Serialize)]
struct Transition<T> {
    previous: Option<T>,
    next: T,
}

#[derive(Clone, Debug, Serialize)]
struct TargetYearAffect {
    target_year: String,
    previous_target_year_status: Option<String>,
    target_year_status: String,
    worship_use_status: Option<String>,
    basis: Option<String>,
    // the length of the gap a bridged year spans
    gap_years: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
struct TargetYearAggregate {
    affected_sites: usize,
    transitions: BTreeMap<String, usize>,
    final_status_counts: BTreeMap<String, usize>,
}

#[derive(Clone, Debug, Serialize)]
struct DiffWarning {
    record_index: usize,
    event_id: Option<String>,
    kind: String,
    message: String,
}

#[derive(Clone, Debug, Serialize)]
struct SourceCoverage {
    by_basis: BTreeMap<String, usize>,
    by_event_type: BTreeMap<String, BTreeMap<String, usize>>,
}

#[derive(Clone, Debug, Serialize)]
struct GeometryChange {
    record_index: usize,
    geometry_role: Option<String>,
    geometry_basis: Option<String>,
    distance_from_previous_m: Option<f64>,
}

#[derive(Clone, Debug)]
struct ProposedEvent {
    record_index: usize,
    event: Value,
}

fn diff(args: DiffArgs) -> Result<DiffOutcome> {
    let conn = Connection::open(&args.db)
        .with_context(|| format!("failed to open staging database {}", args.db.display()))?;
    initialise_staging_schema(&conn)?;
    let parent_batch_id = load_parent_batch_id(&conn, &args.batch_id)?;
    let events = load_proposed_events(&conn, &args.batch_id)?;
    if events.is_empty() {
        bail!(
            "batch {} contains no change-event records; stage JSONL change events or run `pow propose --persist` first",
            args.batch_id
        );
    }
    revalidate_events(&events, &args.schema_dir)?;
    enforce_target_year_affects(&events)?;

    let mut warnings = build_warnings(&events);
    warnings.extend(merge_site_identifiers(&events).1);
    let source_coverage = build_source_coverage(&events);
    let target_years = aggregate_target_years(&events);
    let sites = build_site_changesets(&events);

    Ok(DiffOutcome {
        summary: DiffSummary {
            batch_id: args.batch_id,
            parent_batch_id,
            event_count: events.len(),
            site_count: sites.len(),
        },
        sites,
        target_years,
        warnings,
        source_coverage,
    })
}

fn load_parent_batch_id(conn: &Connection, batch_id: &str) -> Result<Option<String>> {
    let mut stmt = conn.prepare("SELECT parent_batch_id FROM stage_batches WHERE batch_id = ?1")?;
    let mut rows = stmt.query(params![batch_id])?;
    let Some(row) = rows.next()? else {
        bail!("no staged batch found for {batch_id}");
    };
    let value: Option<String> = row.get(0)?;
    Ok(value)
}

fn load_proposed_events(conn: &Connection, batch_id: &str) -> Result<Vec<ProposedEvent>> {
    let mut stmt = conn.prepare(
        "SELECT record_index, parsed_json
         FROM stage_records
         WHERE batch_id = ?1
           AND record_kind IN ('proposed_event', 'jsonl_line', 'json_record')
         ORDER BY record_index",
    )?;
    let rows = stmt.query_map(params![batch_id], |row| {
        let record_index: i64 = row.get(0)?;
        let parsed_json: Option<String> = row.get(1)?;
        Ok((record_index, parsed_json))
    })?;
    let mut events = Vec::new();
    for row in rows {
        let (record_index, parsed_json) = row?;
        let parsed_json = parsed_json
            .with_context(|| format!("stage record {record_index} has no parsed_json"))?;
        let event = serde_json::from_str::<Value>(&parsed_json)
            .with_context(|| format!("stage record {record_index} is not valid JSON"))?;
        events.push(ProposedEvent {
            record_index: record_index as usize,
            event,
        });
    }
    Ok(events)
}

fn revalidate_events(events: &[ProposedEvent], schema_dir: &Path) -> Result<()> {
    let validators = SchemaValidators::load(schema_dir)?;
    let mut summary = ValidationSummary::new(Path::new("pow diff"), "jsonl");
    for event in events {
        validate_json_record(&event.event, event.record_index, &validators, &mut summary);
    }
    if !summary.errors.is_empty() {
        for diagnostic in &summary.errors {
            print_diagnostic_to_stderr("ERROR", diagnostic);
        }
        bail!("staged events failed re-validation against change-event schema");
    }
    Ok(())
}

fn enforce_target_year_affects(events: &[ProposedEvent]) -> Result<()> {
    for event in events {
        if event_payload_type(&event.event) != Some("worship_function_update") {
            continue;
        }
        let affects = event
            .event
            .pointer("/payload/target_year_affects")
            .and_then(Value::as_array);
        if affects.is_none_or(|values| values.is_empty()) {
            bail!(
                "record {} carries a worship_function_update payload with empty target_year_affects; pow diff v1 refuses to infer target-year state from prose",
                event.record_index
            );
        }
    }
    Ok(())
}

fn event_payload_type(event: &Value) -> Option<&str> {
    event
        .pointer("/payload/payload_type")
        .and_then(Value::as_str)
}

fn event_event_type(event: &Value) -> &str {
    event
        .get("event_type")
        .and_then(Value::as_str)
        .unwrap_or("<unknown>")
}

fn event_event_id(event: &Value) -> Option<&str> {
    event.get("event_id").and_then(Value::as_str)
}

fn event_recorded_at(event: &Value) -> &str {
    event
        .get("recorded_at")
        .and_then(Value::as_str)
        .unwrap_or("")
}

type SiteKey = (
    String,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
);

// a changeset's key and identifiers: (key, site_id, matched, candidate,
// registry_site_id). the place registry's id groups and names a v2 place
fn site_key_for_event(event: &Value) -> SiteKey {
    let target = event.get("target");
    let field = |name: &str| {
        target
            .and_then(|t| t.get(name))
            .and_then(Value::as_str)
            .map(str::to_owned)
    };
    let site_id = field("site_id");
    let matched = field("matched_current_site_id");
    let candidate = field("candidate_site_id");
    // the place registry's id groups a place's events whenever an event
    // carries one, with or without a master site uuid: places that share a
    // map point stay apart, a candidate place is grouped by its place, and
    // one place is never counted under two keys. the master uuid is kept
    let registry = field("registry_site_id");
    if let Some(value) = registry.as_ref() {
        return (
            format!("place:{value}"),
            site_id,
            matched,
            candidate,
            Some(value.clone()),
        );
    }
    if let Some(value) = site_id.as_ref() {
        return (
            format!("site:{value}"),
            Some(value.clone()),
            matched,
            candidate,
            None,
        );
    }
    if let Some(value) = matched.as_ref() {
        return (
            format!("matched:{value}"),
            None,
            Some(value.clone()),
            candidate,
            None,
        );
    }
    if let Some(value) = candidate.as_ref() {
        return (
            format!("candidate:{value}"),
            None,
            None,
            Some(value.clone()),
            None,
        );
    }
    ("<unknown>".to_owned(), None, None, None, None)
}

// (site_id, matched, candidate, registry_site_id, alias refs): the alias
// refs are every map match and candidate id the key's events carry
type SiteIdTuple = (
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    BTreeSet<String>,
);

// each changeset's identifiers, merged over all of its events: an
// identifier takes the value whichever event carries it, so a master site
// uuid carried by any event of a registry place is kept in any event order,
// and the smaller of two values is kept whatever the order. several map
// matches or candidate ids for one place are aliases (several openstreetmap
// objects can stand for one place): each is kept as an alias ref and none is
// a conflict. two different master site uuids or registry site_ids under one
// key are a conflict, and each event carrying a value that was not kept is
// reported
fn merge_site_identifiers(
    events: &[ProposedEvent],
) -> (BTreeMap<String, SiteIdTuple>, Vec<DiffWarning>) {
    let mut keys_to_ids: BTreeMap<String, SiteIdTuple> = BTreeMap::new();
    for event in events {
        let (key, site_id, matched, candidate, registry) = site_key_for_event(&event.event);
        let ids = keys_to_ids
            .entry(key)
            .or_insert((None, None, None, None, BTreeSet::new()));
        ids.4
            .extend(matched.iter().chain(candidate.iter()).cloned());
        for (slot, value) in [
            (&mut ids.0, site_id),
            (&mut ids.1, matched),
            (&mut ids.2, candidate),
            (&mut ids.3, registry),
        ] {
            if let Some(value) = value
                && slot.as_ref().is_none_or(|kept| value < *kept)
            {
                *slot = Some(value);
            }
        }
    }
    let mut warnings = Vec::new();
    for event in events {
        let (key, site_id, _, _, registry) = site_key_for_event(&event.event);
        let Some(kept) = keys_to_ids.get(&key) else {
            continue;
        };
        for (name, value, kept) in [
            ("site_id", site_id, &kept.0),
            ("registry_site_id", registry, &kept.3),
        ] {
            if let Some(value) = value
                && kept.as_ref() != Some(&value)
            {
                warnings.push(DiffWarning {
                    record_index: event.record_index,
                    event_id: event_event_id(&event.event).map(str::to_owned),
                    kind: "site_identifier_conflict".to_owned(),
                    message: format!(
                        "{key} carries {name} {value:?} here and {:?} elsewhere; one place \
                         must carry one {name} (record {})",
                        kept.as_deref().unwrap_or_default(),
                        event.record_index
                    ),
                });
            }
        }
    }
    (keys_to_ids, warnings)
}

fn build_site_changesets(events: &[ProposedEvent]) -> Vec<SiteChangeset> {
    let mut grouped: BTreeMap<String, Vec<&ProposedEvent>> = BTreeMap::new();
    let (mut keys_to_ids, _) = merge_site_identifiers(events);
    for event in events {
        let (key, ..) = site_key_for_event(&event.event);
        grouped.entry(key).or_default().push(event);
    }

    grouped
        .into_iter()
        .map(|(key, list)| {
            let mut events_sorted = list;
            events_sorted.sort_by(|a, b| {
                event_recorded_at(&a.event)
                    .cmp(event_recorded_at(&b.event))
                    .then(a.record_index.cmp(&b.record_index))
            });
            let (site_id, matched_current_site_id, candidate_site_id, registry_site_id, refs) =
                keys_to_ids
                    .remove(&key)
                    .unwrap_or((None, None, None, None, BTreeSet::new()));
            let alias_refs: Vec<String> = refs
                .into_iter()
                .filter(|value| {
                    Some(value) != matched_current_site_id.as_ref()
                        && Some(value) != candidate_site_id.as_ref()
                })
                .collect();
            let mut summaries = Vec::with_capacity(events_sorted.len());
            for event in &events_sorted {
                summaries.push(EventSummary {
                    record_index: event.record_index,
                    event_id: event_event_id(&event.event)
                        .unwrap_or("<missing>")
                        .to_owned(),
                    event_type: event_event_type(&event.event).to_owned(),
                    recorded_at: event_recorded_at(&event.event).to_owned(),
                });
            }
            let worship_use_status = reduce_string_transition(
                &events_sorted,
                "/payload/previous_worship_use_status",
                "/payload/worship_use_status",
            );
            let denomination_set = reduce_string_array_transition(
                &events_sorted,
                "/payload/previous_denomination_set",
                "/payload/denomination_set",
            );
            let purpose_set = reduce_string_array_transition(
                &events_sorted,
                "/payload/previous_purpose_set",
                "/payload/purpose_set",
            );
            let site_type = reduce_string_transition(
                &events_sorted,
                "/payload/previous_site_type",
                "/payload/site_type",
            );
            let (organisation_links_added, organisation_links_removed) =
                reduce_organisation_links(&events_sorted);
            let geometry_changes = reduce_geometry_changes(&events_sorted);
            let target_year_affects = reduce_target_year_affects(&events_sorted);

            SiteChangeset {
                site_key: key,
                site_id,
                matched_current_site_id,
                candidate_site_id,
                registry_site_id,
                alias_refs,
                event_count: events_sorted.len(),
                events: summaries,
                worship_use_status,
                denomination_set,
                purpose_set,
                site_type,
                organisation_links_added,
                organisation_links_removed,
                geometry_changes,
                target_year_affects,
            }
        })
        .collect()
}

fn reduce_string_transition(
    events: &[&ProposedEvent],
    previous_pointer: &str,
    next_pointer: &str,
) -> Option<Transition<String>> {
    let previous = events
        .iter()
        .find_map(|event| {
            event
                .event
                .pointer(previous_pointer)
                .and_then(Value::as_str)
                .map(str::to_owned)
        })
        .or(None);
    let next = events.iter().rev().find_map(|event| {
        event
            .event
            .pointer(next_pointer)
            .and_then(Value::as_str)
            .map(str::to_owned)
    })?;
    if previous.as_deref() == Some(next.as_str()) {
        return None;
    }
    Some(Transition { previous, next })
}

fn reduce_string_array_transition(
    events: &[&ProposedEvent],
    previous_pointer: &str,
    next_pointer: &str,
) -> Option<Transition<Vec<String>>> {
    let previous: Option<Vec<String>> = events.iter().find_map(|event| {
        event
            .event
            .pointer(previous_pointer)
            .and_then(Value::as_array)
            .map(|values| string_array(values))
    });
    let next: Vec<String> = events.iter().rev().find_map(|event| {
        event
            .event
            .pointer(next_pointer)
            .and_then(Value::as_array)
            .map(|values| string_array(values))
    })?;
    if previous.as_deref() == Some(next.as_slice()) {
        return None;
    }
    Some(Transition { previous, next })
}

fn string_array(values: &[Value]) -> Vec<String> {
    let mut out: Vec<String> = values
        .iter()
        .filter_map(|value| value.as_str().map(str::to_owned))
        .collect();
    out.sort();
    out.dedup();
    out
}

fn reduce_organisation_links(events: &[&ProposedEvent]) -> (Vec<Value>, Vec<Value>) {
    let mut added = Vec::new();
    let mut removed = Vec::new();
    for event in events {
        if event_payload_type(&event.event) == Some("organisation_link_update")
            && let Some(value) = event
                .event
                .pointer("/payload/organisation_link")
                .or_else(|| event.event.pointer("/payload"))
        {
            let event_type = event_event_type(&event.event);
            if event_type == "organisation_use_started" {
                added.push(value.clone());
            } else if event_type == "organisation_use_ended" {
                removed.push(value.clone());
            }
        }
        if let Some(links) = event
            .event
            .pointer("/payload/organisation_links")
            .and_then(Value::as_array)
        {
            for link in links {
                added.push(link.clone());
            }
        }
        if let Some(links) = event
            .event
            .pointer("/payload/previous_organisation_links")
            .and_then(Value::as_array)
        {
            for link in links {
                removed.push(link.clone());
            }
        }
    }
    (added, removed)
}

fn reduce_geometry_changes(events: &[&ProposedEvent]) -> Vec<GeometryChange> {
    events
        .iter()
        .filter_map(|event| {
            let payload_type = event_payload_type(&event.event)?;
            if payload_type != "geometry_update" && payload_type != "site_relocation" {
                return None;
            }
            Some(GeometryChange {
                record_index: event.record_index,
                geometry_role: event
                    .event
                    .pointer("/payload/geometry_role")
                    .and_then(Value::as_str)
                    .map(str::to_owned),
                geometry_basis: event
                    .event
                    .pointer("/payload/geometry_basis")
                    .and_then(Value::as_str)
                    .map(str::to_owned),
                distance_from_previous_m: event
                    .event
                    .pointer("/payload/distance_from_previous_m")
                    .and_then(Value::as_f64)
                    .or_else(|| {
                        event
                            .event
                            .pointer("/payload/distance_m")
                            .and_then(Value::as_f64)
                    }),
            })
        })
        .collect()
}

fn reduce_target_year_affects(events: &[&ProposedEvent]) -> Vec<TargetYearAffect> {
    let mut affects = Vec::new();
    for event in events {
        let Some(list) = event
            .event
            .pointer("/payload/target_year_affects")
            .and_then(Value::as_array)
        else {
            continue;
        };
        for entry in list {
            let target_year = entry
                .get("target_year")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_owned();
            let target_year_status = entry
                .get("target_year_status")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_owned();
            let previous = entry
                .get("previous_target_year_status")
                .and_then(Value::as_str)
                .map(str::to_owned);
            let worship_use_status = entry
                .get("worship_use_status")
                .and_then(Value::as_str)
                .map(str::to_owned);
            let basis = entry
                .get("basis")
                .and_then(Value::as_str)
                .map(str::to_owned);
            let gap_years = entry.get("gap_years").and_then(Value::as_i64);
            affects.push(TargetYearAffect {
                target_year,
                previous_target_year_status: previous,
                target_year_status,
                worship_use_status,
                basis,
                gap_years,
            });
        }
    }
    affects.sort_by(|a, b| a.target_year.cmp(&b.target_year));
    affects
}

fn aggregate_target_years(events: &[ProposedEvent]) -> BTreeMap<String, TargetYearAggregate> {
    // Collapse to one net transition per (target_year, site_key) so a site with
    // multiple events at the same target year is counted once. The "before"
    // state is the earliest event's previous_target_year_status; the "after"
    // state is the latest event's target_year_status (chronological by
    // recorded_at, falling back to record_index for ties).
    struct PerPair {
        first_at: String,
        first_index: usize,
        previous: Option<String>,
        last_at: String,
        last_index: usize,
        next: String,
    }

    let mut per_pair: BTreeMap<(String, String), PerPair> = BTreeMap::new();
    for event in events {
        let (site_key, _, _, _, _) = site_key_for_event(&event.event);
        let recorded_at = event_recorded_at(&event.event).to_owned();
        let record_index = event.record_index;
        let Some(list) = event
            .event
            .pointer("/payload/target_year_affects")
            .and_then(Value::as_array)
        else {
            continue;
        };
        for entry in list {
            let Some(target_year) = entry.get("target_year").and_then(Value::as_str) else {
                continue;
            };
            let Some(next_status) = entry.get("target_year_status").and_then(Value::as_str) else {
                continue;
            };
            let previous_status = entry
                .get("previous_target_year_status")
                .and_then(Value::as_str)
                .map(str::to_owned);
            let key = (target_year.to_owned(), site_key.clone());
            per_pair
                .entry(key)
                .and_modify(|state| {
                    let earlier = recorded_at < state.first_at
                        || (recorded_at == state.first_at && record_index < state.first_index);
                    let later = recorded_at > state.last_at
                        || (recorded_at == state.last_at && record_index > state.last_index);
                    if earlier {
                        state.first_at = recorded_at.clone();
                        state.first_index = record_index;
                        state.previous = previous_status.clone();
                    }
                    if later {
                        state.last_at = recorded_at.clone();
                        state.last_index = record_index;
                        state.next = next_status.to_owned();
                    }
                })
                .or_insert_with(|| PerPair {
                    first_at: recorded_at.clone(),
                    first_index: record_index,
                    previous: previous_status.clone(),
                    last_at: recorded_at.clone(),
                    last_index: record_index,
                    next: next_status.to_owned(),
                });
        }
    }

    let mut by_year: BTreeMap<String, TargetYearAggregate> = BTreeMap::new();
    for ((year, _site_key), state) in per_pair {
        let aggregate = by_year.entry(year).or_insert_with(|| TargetYearAggregate {
            affected_sites: 0,
            transitions: BTreeMap::new(),
            final_status_counts: BTreeMap::new(),
        });
        let prev = state.previous.as_deref().unwrap_or("<none>");
        let transition_key = format!("{prev} -> {}", state.next);
        aggregate.affected_sites += 1;
        *aggregate.transitions.entry(transition_key).or_insert(0) += 1;
        *aggregate.final_status_counts.entry(state.next).or_insert(0) += 1;
    }
    by_year
}

fn build_warnings(events: &[ProposedEvent]) -> Vec<DiffWarning> {
    let mut warnings = Vec::new();
    for event in events {
        let event_id = event_event_id(&event.event).map(str::to_owned);
        let event_type = event_event_type(&event.event);

        if event_type.starts_with("denomination_") {
            let taxonomy_version = event.event.get("taxonomy_version").and_then(Value::as_str);
            if taxonomy_version.is_none_or(str::is_empty) {
                warnings.push(DiffWarning {
                    record_index: event.record_index,
                    event_id: event_id.clone(),
                    kind: "missing_taxonomy_version".to_owned(),
                    message: format!(
                        "denomination event lacks taxonomy_version (record {})",
                        event.record_index
                    ),
                });
            }
        }

        if event
            .event
            .pointer("/effective/basis")
            .and_then(Value::as_str)
            == Some("reviewer_inference")
        {
            warnings.push(DiffWarning {
                record_index: event.record_index,
                event_id: event_id.clone(),
                kind: "weak_basis".to_owned(),
                message: format!(
                    "event basis is reviewer_inference; reviewer should confirm the underlying source (record {})",
                    event.record_index
                ),
            });
        }

        if let Some(refs) = event.event.get("source_refs").and_then(Value::as_array) {
            for source_ref in refs {
                let licence = source_ref
                    .get("licence_status")
                    .and_then(Value::as_str)
                    .unwrap_or("");
                if matches!(licence, "needs_review" | "restricted") {
                    warnings.push(DiffWarning {
                        record_index: event.record_index,
                        event_id: event_id.clone(),
                        kind: "licence_attention".to_owned(),
                        message: format!(
                            "source ref licence_status={licence:?} requires reviewer attention (record {})",
                            event.record_index
                        ),
                    });
                }
            }
        }

        if event
            .event
            .pointer("/review/review_status")
            .and_then(Value::as_str)
            == Some("accepted")
            && event
                .event
                .get("payload_hash")
                .map(Value::is_null)
                .unwrap_or(true)
        {
            warnings.push(DiffWarning {
                record_index: event.record_index,
                event_id,
                kind: "missing_payload_hash".to_owned(),
                message: format!(
                    "accepted event is missing payload_hash (record {})",
                    event.record_index
                ),
            });
        }
    }
    warnings
}

fn build_source_coverage(events: &[ProposedEvent]) -> SourceCoverage {
    let mut by_basis: BTreeMap<String, usize> = BTreeMap::new();
    let mut by_event_type: BTreeMap<String, BTreeMap<String, usize>> = BTreeMap::new();
    for event in events {
        let basis = event
            .event
            .pointer("/effective/basis")
            .and_then(Value::as_str)
            .unwrap_or("<missing>")
            .to_owned();
        let event_type = event_event_type(&event.event).to_owned();
        *by_basis.entry(basis.clone()).or_insert(0) += 1;
        *by_event_type
            .entry(event_type)
            .or_default()
            .entry(basis)
            .or_insert(0) += 1;
    }
    SourceCoverage {
        by_basis,
        by_event_type,
    }
}

fn print_diff_text_report(outcome: &DiffOutcome) -> Result<()> {
    println!("pow diff: {}", outcome.summary.batch_id);
    if let Some(parent) = &outcome.summary.parent_batch_id {
        println!("source batch: {parent}");
    }
    println!("events: {}", outcome.summary.event_count);
    println!("sites: {}", outcome.summary.site_count);
    println!();

    println!("Per-site changesets:");
    if outcome.sites.is_empty() {
        println!("  (no sites)");
    }
    for site in &outcome.sites {
        println!();
        println!("  Site {}", site.site_key);
        if let Some(value) = &site.matched_current_site_id
            && site.site_id.is_none()
        {
            println!("    matched current site id: {value}");
        }
        if let Some(value) = &site.candidate_site_id {
            println!("    candidate site id: {value}");
        }
        if !site.alias_refs.is_empty() {
            println!("    alias refs: {}", site.alias_refs.join(", "));
        }
        println!("    events: {}", site.event_count);
        for summary in &site.events {
            println!(
                "      - record {} {} ({}) at {}",
                summary.record_index, summary.event_id, summary.event_type, summary.recorded_at
            );
        }
        if let Some(transition) = &site.worship_use_status {
            println!(
                "    worship_use_status: {} -> {}",
                option_or_none(&transition.previous),
                transition.next
            );
        }
        if let Some(transition) = &site.denomination_set {
            println!(
                "    denomination_set: {} -> {}",
                option_array_or_none(&transition.previous),
                array_inline(&transition.next)
            );
        }
        if let Some(transition) = &site.purpose_set {
            println!(
                "    purpose_set: {} -> {}",
                option_array_or_none(&transition.previous),
                array_inline(&transition.next)
            );
        }
        if let Some(transition) = &site.site_type {
            println!(
                "    site_type: {} -> {}",
                option_or_none(&transition.previous),
                transition.next
            );
        }
        if !site.organisation_links_added.is_empty() {
            println!(
                "    organisation links added: {}",
                site.organisation_links_added.len()
            );
        }
        if !site.organisation_links_removed.is_empty() {
            println!(
                "    organisation links removed: {}",
                site.organisation_links_removed.len()
            );
        }
        for change in &site.geometry_changes {
            println!(
                "    geometry change (record {}): role={}, basis={}, distance_m={}",
                change.record_index,
                change.geometry_role.as_deref().unwrap_or("<none>"),
                change.geometry_basis.as_deref().unwrap_or("<none>"),
                change
                    .distance_from_previous_m
                    .map(|value| format!("{value:.1}"))
                    .unwrap_or_else(|| "<none>".to_owned())
            );
        }
        if !site.target_year_affects.is_empty() {
            println!("    target year affects:");
            for affect in &site.target_year_affects {
                let prev = affect
                    .previous_target_year_status
                    .as_deref()
                    .unwrap_or("<none>");
                let worship = affect.worship_use_status.as_deref().unwrap_or("<unset>");
                let basis = affect.basis.as_deref().unwrap_or("<unset>");
                println!(
                    "      {}: {} -> {} (worship_use_status={}, basis={})",
                    affect.target_year, prev, affect.target_year_status, worship, basis
                );
            }
        }
    }

    println!();
    println!("Per-target-year summary:");
    if outcome.target_years.is_empty() {
        println!("  (no target-year affects)");
    }
    for (year, aggregate) in &outcome.target_years {
        println!("  {year}: {} affected site(s)", aggregate.affected_sites);
        for (transition, count) in &aggregate.transitions {
            println!("    {transition}: {count}");
        }
    }

    println!();
    println!("Warnings:");
    if outcome.warnings.is_empty() {
        println!("  (no warnings)");
    }
    for warning in &outcome.warnings {
        println!(
            "  [{}] record {}: {}",
            warning.kind, warning.record_index, warning.message
        );
    }

    println!();
    println!("Source coverage (event basis):");
    if outcome.source_coverage.by_basis.is_empty() {
        println!("  (no events)");
    }
    let total: usize = outcome.source_coverage.by_basis.values().sum();
    for (basis, count) in &outcome.source_coverage.by_basis {
        let pct = if total > 0 {
            (*count as f64 / total as f64) * 100.0
        } else {
            0.0
        };
        println!("  {basis}: {count} ({pct:.0}%)");
    }
    Ok(())
}

fn print_diff_json_report(outcome: &DiffOutcome) -> Result<()> {
    println!("{}", serde_json::to_string_pretty(outcome)?);
    Ok(())
}

fn option_or_none(value: &Option<String>) -> &str {
    value.as_deref().unwrap_or("<none>")
}

fn option_array_or_none(value: &Option<Vec<String>>) -> String {
    match value {
        Some(values) => array_inline(values),
        None => "<none>".to_owned(),
    }
}

fn array_inline(values: &[String]) -> String {
    if values.is_empty() {
        "[]".to_owned()
    } else {
        format!("[{}]", values.join(", "))
    }
}

fn initialise_staging_schema(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS stage_batches (
            batch_id TEXT PRIMARY KEY,
            input_path TEXT NOT NULL,
            input_format TEXT NOT NULL,
            input_sha256 TEXT NOT NULL,
            input_bytes INTEGER NOT NULL,
            staged_at TEXT NOT NULL,
            records_checked INTEGER NOT NULL,
            records_stored INTEGER NOT NULL,
            error_count INTEGER NOT NULL,
            warning_count INTEGER NOT NULL,
            validation_summary_json TEXT NOT NULL,
            raw_input BLOB NOT NULL,
            parent_batch_id TEXT REFERENCES stage_batches(batch_id)
        );

        CREATE TABLE IF NOT EXISTS stage_records (
            batch_id TEXT NOT NULL,
            record_index INTEGER NOT NULL,
            record_kind TEXT NOT NULL,
            raw_record TEXT NOT NULL,
            parsed_json TEXT,
            PRIMARY KEY (batch_id, record_index),
            FOREIGN KEY (batch_id) REFERENCES stage_batches(batch_id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS validation_diagnostics (
            diagnostic_id INTEGER PRIMARY KEY AUTOINCREMENT,
            batch_id TEXT NOT NULL,
            severity TEXT NOT NULL CHECK (severity IN ('error', 'warning')),
            record INTEGER,
            field TEXT,
            path TEXT,
            message TEXT NOT NULL,
            FOREIGN KEY (batch_id) REFERENCES stage_batches(batch_id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_stage_batches_sha256
            ON stage_batches(input_sha256);

        CREATE INDEX IF NOT EXISTS idx_stage_records_batch
            ON stage_records(batch_id);

        CREATE INDEX IF NOT EXISTS idx_validation_diagnostics_batch
            ON validation_diagnostics(batch_id, severity);

        CREATE INDEX IF NOT EXISTS idx_stage_batches_parent
            ON stage_batches(parent_batch_id);
        ",
    )?;
    ensure_stage_batches_columns(conn)?;
    Ok(())
}

fn ensure_stage_batches_columns(conn: &Connection) -> Result<()> {
    let mut has_parent = false;
    let mut stmt = conn.prepare("PRAGMA table_info(stage_batches)")?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;
    for row in rows {
        if row? == "parent_batch_id" {
            has_parent = true;
            break;
        }
    }
    drop(stmt);
    if !has_parent {
        conn.execute(
            "ALTER TABLE stage_batches ADD COLUMN parent_batch_id TEXT REFERENCES stage_batches(batch_id)",
            [],
        )?;
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_stage_batches_parent ON stage_batches(parent_batch_id)",
            [],
        )?;
    }
    Ok(())
}

fn write_diagnostics(
    tx: &rusqlite::Transaction<'_>,
    batch_id: &str,
    severity: &str,
    diagnostics: &[Diagnostic],
) -> Result<()> {
    for diagnostic in diagnostics {
        tx.execute(
            "INSERT INTO validation_diagnostics (
                batch_id, severity, record, field, path, message
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                batch_id,
                severity,
                diagnostic.record.map(|record| record as i64),
                diagnostic.field.as_deref(),
                diagnostic.path.as_deref(),
                &diagnostic.message,
            ],
        )?;
    }
    Ok(())
}

fn validate_json_file(
    input: &Path,
    schema_dir: &Path,
    mode: ValidationMode,
) -> Result<ValidationSummary> {
    let mut summary = ValidationSummary::new(input, "json");
    let validators = SchemaValidators::load(schema_dir)?;
    let file = File::open(input).with_context(|| format!("failed to open {}", input.display()))?;
    let value: Value = serde_json::from_reader(file)
        .with_context(|| format!("failed to parse JSON in {}", input.display()))?;

    match value {
        Value::Array(values) => {
            for (index, value) in values.iter().enumerate() {
                validate_json_record_with_mode(value, index + 1, &validators, &mut summary, mode);
            }
        }
        value => validate_json_record_with_mode(&value, 1, &validators, &mut summary, mode),
    }

    Ok(summary)
}

fn validate_jsonl_file(
    input: &Path,
    schema_dir: &Path,
    mode: ValidationMode,
) -> Result<ValidationSummary> {
    let mut summary = ValidationSummary::new(input, "jsonl");
    let validators = SchemaValidators::load(schema_dir)?;
    let file = File::open(input).with_context(|| format!("failed to open {}", input.display()))?;

    for (index, line) in BufReader::new(file).lines().enumerate() {
        let line_number = index + 1;
        let line = line.with_context(|| format!("failed to read line {line_number}"))?;
        if line.trim().is_empty() {
            continue;
        }
        match serde_json::from_str::<Value>(&line) {
            Ok(value) => {
                validate_json_record_with_mode(&value, line_number, &validators, &mut summary, mode)
            }
            Err(error) => summary.error(
                Some(line_number),
                None,
                None,
                format!("invalid JSON line: {error}"),
            ),
        }
    }

    Ok(summary)
}

fn validate_json_record(
    value: &Value,
    record: usize,
    validators: &SchemaValidators,
    summary: &mut ValidationSummary,
) {
    validate_json_record_with_mode(value, record, validators, summary, ValidationMode::Staging);
}

fn validate_json_record_with_mode(
    value: &Value,
    record: usize,
    validators: &SchemaValidators,
    summary: &mut ValidationSummary,
    mode: ValidationMode,
) {
    summary.records_checked += 1;

    let Some(schema_version) = value.get("schema_version").and_then(Value::as_str) else {
        summary.error(
            Some(record),
            Some("schema_version"),
            None,
            "missing schema_version",
        );
        return;
    };

    let validator = if schema_version.starts_with("change-event.") {
        &validators.change_event
    } else if schema_version.starts_with("geometry-history.") {
        &validators.geometry_history
    } else {
        summary.error(
            Some(record),
            Some("schema_version"),
            None,
            format!("unsupported schema_version {schema_version:?}"),
        );
        return;
    };

    for error in validator.iter_errors(value) {
        summary.error(
            Some(record),
            None,
            Some(&error.instance_path().to_string()),
            error.to_string(),
        );
    }

    validate_json_temporal_rules(value, record, summary);
    validate_json_geometry_rules(value, record, summary);
    validate_change_event_source_reference_rules(value, record, summary);
    validate_change_event_replay_rules(value, record, summary);
    if mode == ValidationMode::PublicExport {
        validate_change_event_public_export_rules(value, record, summary);
    }
}

struct SchemaValidators {
    change_event: Validator,
    geometry_history: Validator,
}

impl SchemaValidators {
    fn load(schema_dir: &Path) -> Result<Self> {
        let change_event = read_json(schema_dir.join("change-event.schema.json"))?;
        let geometry_history = read_json(schema_dir.join("geometry-history.schema.json"))?;
        let site = read_json(schema_dir.join("site.schema.json"))?;
        let structure = read_json(schema_dir.join("structure.schema.json"))?;

        let registry = Registry::new()
            .add(
                "https://go-bayes.github.io/places-of-worship/schemas/change-event.schema.json",
                change_event.clone(),
            )?
            .add(
                "https://go-bayes.github.io/places-of-worship/schemas/geometry-history.schema.json",
                geometry_history.clone(),
            )?
            .add(
                "https://go-bayes.github.io/places-of-worship/schemas/site.schema.json",
                site,
            )?
            .add(
                "https://go-bayes.github.io/places-of-worship/schemas/structure.schema.json",
                structure,
            )?
            .prepare()?;

        let change_event = jsonschema::options()
            .with_registry(&registry)
            .should_validate_formats(true)
            .build(&change_event)?;
        let geometry_history = jsonschema::options()
            .with_registry(&registry)
            .should_validate_formats(true)
            .build(&geometry_history)?;

        Ok(Self {
            change_event,
            geometry_history,
        })
    }
}

fn read_json(path: PathBuf) -> Result<Value> {
    let file = File::open(&path).with_context(|| format!("failed to open {}", path.display()))?;
    serde_json::from_reader(file)
        .with_context(|| format!("failed to parse JSON in {}", path.display()))
}

fn validate_change_event_replay_rules(
    value: &Value,
    record: usize,
    summary: &mut ValidationSummary,
) {
    if !is_change_event(value) {
        return;
    }

    let accepted = value
        .pointer("/review/review_status")
        .and_then(Value::as_str)
        .is_some_and(|status| status == "accepted");
    if accepted && value.get("payload_hash").is_none_or(Value::is_null) {
        summary.error(
            Some(record),
            Some("payload_hash"),
            Some("/payload_hash"),
            "accepted change events must include payload_hash for deterministic replay",
        );
    }
}

fn validate_change_event_source_reference_rules(
    value: &Value,
    record: usize,
    summary: &mut ValidationSummary,
) {
    if !is_change_event(value) {
        return;
    }
    if let Some(payload) = value.get("payload") {
        validate_source_references_in_value(payload, record, "/payload", summary);
    }
}

fn validate_change_event_public_export_rules(
    value: &Value,
    record: usize,
    summary: &mut ValidationSummary,
) {
    if !is_change_event(value) {
        return;
    }
    if value
        .pointer("/payload/culturally_sensitive")
        .and_then(Value::as_bool)
        != Some(true)
    {
        return;
    }
    if value
        .pointer("/review/display_clearance")
        .and_then(Value::as_str)
        != Some("cleared_for_public_display")
    {
        summary.error(
            Some(record),
            Some("display_clearance"),
            Some("/review/display_clearance"),
            "culturally sensitive site-level payloads require review.display_clearance=cleared_for_public_display before public export",
        );
    }
}

fn is_change_event(value: &Value) -> bool {
    value
        .get("schema_version")
        .and_then(Value::as_str)
        .is_some_and(|schema_version| schema_version.starts_with("change-event."))
}

fn validate_json_temporal_rules(value: &Value, record: usize, summary: &mut ValidationSummary) {
    if let Some(effective) = value.get("effective") {
        validate_date_order(
            effective,
            record,
            "/effective/not_earlier_than",
            "not_earlier_than",
            "/effective/not_later_than",
            "not_later_than",
            summary,
        );
        validate_date_inside_bounds(
            effective,
            record,
            "/effective/effective_date",
            "/effective/not_earlier_than",
            "/effective/not_later_than",
            summary,
        );
    }

    if let Some(interval) = value.get("valid_interval") {
        validate_date_order(
            interval,
            record,
            "/valid_interval/valid_from",
            "valid_from",
            "/valid_interval/valid_to",
            "valid_to",
            summary,
        );
        validate_date_order(
            interval,
            record,
            "/valid_interval/not_earlier_than",
            "not_earlier_than",
            "/valid_interval/not_later_than",
            "not_later_than",
            summary,
        );
    }

    validate_nested_bounded_dates(value, record, "", summary);
}

fn validate_source_references_in_value(
    value: &Value,
    record: usize,
    pointer: &str,
    summary: &mut ValidationSummary,
) {
    match value {
        Value::Object(object) => {
            if let Some(source_references) = object.get("source_references") {
                let source_pointer = join_json_pointer(pointer, "source_references");
                match source_references.as_array() {
                    Some(values) => {
                        for (index, source_reference) in values.iter().enumerate() {
                            validate_source_reference(
                                source_reference,
                                record,
                                &format!("{source_pointer}/{index}"),
                                summary,
                            );
                        }
                    }
                    None => summary.error(
                        Some(record),
                        Some("source_references"),
                        Some(&source_pointer),
                        "source_references must be an array",
                    ),
                }
            }
            for (key, child) in object {
                validate_source_references_in_value(
                    child,
                    record,
                    &join_json_pointer(pointer, key),
                    summary,
                );
            }
        }
        Value::Array(values) => {
            for (index, child) in values.iter().enumerate() {
                validate_source_references_in_value(
                    child,
                    record,
                    &format!("{pointer}/{index}"),
                    summary,
                );
            }
        }
        _ => {}
    }
}

fn validate_source_reference(
    value: &Value,
    record: usize,
    pointer: &str,
    summary: &mut ValidationSummary,
) {
    let Some(object) = value.as_object() else {
        summary.error(
            Some(record),
            Some("source_references"),
            Some(pointer),
            "source reference must be an object",
        );
        return;
    };

    let has_title = object
        .get("title")
        .and_then(Value::as_str)
        .is_some_and(|title| !title.trim().is_empty());
    if !has_title {
        summary.error(
            Some(record),
            Some("title"),
            Some(&format!("{pointer}/title")),
            "source reference requires a non-empty title",
        );
    }

    let has_url = object
        .get("url")
        .and_then(Value::as_str)
        .is_some_and(|url| !url.trim().is_empty());
    let has_archive_ref = object.get("archive_ref").is_some_and(Value::is_object);
    if !has_url && !has_archive_ref {
        summary.error(
            Some(record),
            Some("source_references"),
            Some(pointer),
            "source reference requires either url or archive_ref",
        );
    }

    for field in ["source_date", "consulted_date"] {
        if let Some(date) = object.get(field).and_then(Value::as_str)
            && !is_valid_partial_date(date)
        {
            summary.error(
                Some(record),
                Some(field),
                Some(&format!("{pointer}/{field}")),
                format!("{field} must be YYYY, YYYY-MM, or YYYY-MM-DD"),
            );
        }
    }

    if let Some(archive_ref) = object.get("archive_ref").and_then(Value::as_object)
        && let Some(date) = archive_ref.get("consulted_date").and_then(Value::as_str)
        && !is_valid_partial_date(date)
    {
        summary.error(
            Some(record),
            Some("consulted_date"),
            Some(&format!("{pointer}/archive_ref/consulted_date")),
            "archive_ref.consulted_date must be YYYY, YYYY-MM, or YYYY-MM-DD",
        );
    }
}

fn validate_nested_bounded_dates(
    value: &Value,
    record: usize,
    pointer: &str,
    summary: &mut ValidationSummary,
) {
    match value {
        Value::Object(object) => {
            if object.contains_key("value")
                || object.contains_key("not_earlier_than")
                || object.contains_key("not_later_than")
            {
                validate_bounded_date_object(object, record, pointer, summary);
            }
            for (key, child) in object {
                validate_nested_bounded_dates(
                    child,
                    record,
                    &join_json_pointer(pointer, key),
                    summary,
                );
            }
        }
        Value::Array(values) => {
            for (index, child) in values.iter().enumerate() {
                validate_nested_bounded_dates(
                    child,
                    record,
                    &format!("{pointer}/{index}"),
                    summary,
                );
            }
        }
        _ => {}
    }
}

fn validate_bounded_date_object(
    object: &serde_json::Map<String, Value>,
    record: usize,
    pointer: &str,
    summary: &mut ValidationSummary,
) {
    let lower = bounded_date_field(object, "not_earlier_than", record, pointer, summary);
    let value = bounded_date_field(object, "value", record, pointer, summary);
    let upper = bounded_date_field(object, "not_later_than", record, pointer, summary);

    if let (Some(lower), Some(upper)) = (lower, upper)
        && lower.earliest > upper.latest
    {
        summary.error(
            Some(record),
            Some("not_earlier_than"),
            Some(&join_json_pointer(pointer, "not_earlier_than")),
            "not_earlier_than must be on or before not_later_than",
        );
    }
    if let (Some(value), Some(lower)) = (value, lower)
        && value.latest < lower.earliest
    {
        summary.error(
            Some(record),
            Some("value"),
            Some(&join_json_pointer(pointer, "value")),
            "value must not fall before not_earlier_than",
        );
    }
    if let (Some(value), Some(upper)) = (value, upper)
        && value.earliest > upper.latest
    {
        summary.error(
            Some(record),
            Some("value"),
            Some(&join_json_pointer(pointer, "value")),
            "value must not fall after not_later_than",
        );
    }
}

#[derive(Clone, Copy)]
struct PartialDateBounds {
    earliest: NaiveDate,
    latest: NaiveDate,
}

fn bounded_date_field(
    object: &serde_json::Map<String, Value>,
    field: &str,
    record: usize,
    pointer: &str,
    summary: &mut ValidationSummary,
) -> Option<PartialDateBounds> {
    let date = object.get(field).and_then(Value::as_str)?;
    match parse_partial_date_bounds(date) {
        Some(bounds) => Some(bounds),
        None => {
            summary.error(
                Some(record),
                Some(field),
                Some(&join_json_pointer(pointer, field)),
                format!("{field} must be YYYY, YYYY-MM, or YYYY-MM-DD"),
            );
            None
        }
    }
}

fn parse_partial_date_bounds(value: &str) -> Option<PartialDateBounds> {
    if value.len() == 4 && value.chars().all(|ch| ch.is_ascii_digit()) {
        let year = value.parse::<i32>().ok()?;
        return Some(PartialDateBounds {
            earliest: NaiveDate::from_ymd_opt(year, 1, 1)?,
            latest: NaiveDate::from_ymd_opt(year, 12, 31)?,
        });
    }
    if value.len() == 7 {
        let (year, month) = value.split_once('-')?;
        if year.len() != 4 || !year.chars().all(|ch| ch.is_ascii_digit()) {
            return None;
        }
        let year = year.parse::<i32>().ok()?;
        let month = month.parse::<u32>().ok()?;
        let earliest = NaiveDate::from_ymd_opt(year, month, 1)?;
        let first_next_month = if month == 12 {
            NaiveDate::from_ymd_opt(year + 1, 1, 1)?
        } else {
            NaiveDate::from_ymd_opt(year, month + 1, 1)?
        };
        let latest = first_next_month.checked_sub_days(Days::new(1))?;
        return Some(PartialDateBounds { earliest, latest });
    }
    parse_full_date(value).map(|date| PartialDateBounds {
        earliest: date,
        latest: date,
    })
}

fn join_json_pointer(parent: &str, child: &str) -> String {
    if parent.is_empty() {
        format!("/{child}")
    } else {
        format!("{parent}/{child}")
    }
}

fn validate_date_order(
    parent: &Value,
    record: usize,
    left_pointer: &str,
    left_field: &str,
    right_pointer: &str,
    right_field: &str,
    summary: &mut ValidationSummary,
) {
    let left = pointer_leaf(parent, left_pointer);
    let right = pointer_leaf(parent, right_pointer);
    let (Some(left), Some(right)) = (left, right) else {
        return;
    };
    let (Some(left_date), Some(right_date)) = (parse_full_date(left), parse_full_date(right))
    else {
        return;
    };
    if left_date > right_date {
        summary.error(
            Some(record),
            Some(left_field),
            Some(left_pointer),
            format!("{left_field} must be on or before {right_field}"),
        );
    }
}

fn validate_date_inside_bounds(
    parent: &Value,
    record: usize,
    date_pointer: &str,
    lower_pointer: &str,
    upper_pointer: &str,
    summary: &mut ValidationSummary,
) {
    let Some(date) = pointer_leaf(parent, date_pointer).and_then(parse_full_date) else {
        return;
    };
    if let Some(lower) = pointer_leaf(parent, lower_pointer).and_then(parse_full_date)
        && date < lower
    {
        summary.error(
            Some(record),
            Some("effective_date"),
            Some(date_pointer),
            "effective_date must not fall before not_earlier_than",
        );
    }
    if let Some(upper) = pointer_leaf(parent, upper_pointer).and_then(parse_full_date)
        && date > upper
    {
        summary.error(
            Some(record),
            Some("effective_date"),
            Some(date_pointer),
            "effective_date must not fall after not_later_than",
        );
    }
}

fn pointer_leaf<'a>(parent: &'a Value, pointer: &str) -> Option<&'a str> {
    let leaf = pointer.rsplit('/').next()?;
    parent.get(leaf).and_then(Value::as_str)
}

fn validate_json_geometry_rules(value: &Value, record: usize, summary: &mut ValidationSummary) {
    for pointer in ["/geometry", "/payload/geometry", "/centroid"] {
        if let Some(geometry) = value.pointer(pointer) {
            validate_geojson_geometry(geometry, record, pointer, summary);
        }
    }
}

fn validate_geojson_geometry(
    value: &Value,
    record: usize,
    pointer: &str,
    summary: &mut ValidationSummary,
) {
    let Some(geometry_type) = value.get("type").and_then(Value::as_str) else {
        return;
    };
    let Some(coordinates) = value.get("coordinates") else {
        return;
    };

    match geometry_type {
        "Point" => validate_coordinate_position(coordinates, record, pointer, summary),
        "Polygon" | "MultiPolygon" => {
            validate_nested_coordinates(coordinates, record, pointer, summary)
        }
        _ => {}
    }
}

fn validate_nested_coordinates(
    value: &Value,
    record: usize,
    pointer: &str,
    summary: &mut ValidationSummary,
) {
    if is_position(value) {
        validate_coordinate_position(value, record, pointer, summary);
        return;
    }
    if let Some(values) = value.as_array() {
        for (index, child) in values.iter().enumerate() {
            validate_nested_coordinates(
                child,
                record,
                &format!("{pointer}/coordinates/{index}"),
                summary,
            );
        }
    }
}

fn is_position(value: &Value) -> bool {
    let Some(values) = value.as_array() else {
        return false;
    };
    values.len() >= 2 && values[0].is_number() && values[1].is_number()
}

fn validate_coordinate_position(
    value: &Value,
    record: usize,
    pointer: &str,
    summary: &mut ValidationSummary,
) {
    let Some(values) = value.as_array() else {
        return;
    };
    if values.len() < 2 {
        return;
    }
    let lon = values[0].as_f64();
    let lat = values[1].as_f64();
    match (lon, lat) {
        (Some(lon), Some(lat)) => {
            if !(-180.0..=180.0).contains(&lon) {
                summary.error(
                    Some(record),
                    None,
                    Some(pointer),
                    format!("longitude {lon} is outside -180..180"),
                );
            }
            if !(-90.0..=90.0).contains(&lat) {
                summary.error(
                    Some(record),
                    None,
                    Some(pointer),
                    format!("latitude {lat} is outside -90..90"),
                );
            }
        }
        _ => summary.error(
            Some(record),
            None,
            Some(pointer),
            "coordinates must start with numeric longitude and latitude",
        ),
    }
}

fn validate_csv(input: &Path, template_dir: &Path) -> Result<ValidationSummary> {
    let mut summary = ValidationSummary::new(input, "csv");
    let templates = CsvTemplates::load(template_dir)?;
    let vocabularies =
        ControlledVocabularies::load(&template_dir.join("controlled_vocabularies.csv"))?;

    let mut reader = csv::Reader::from_path(input)
        .with_context(|| format!("failed to open {}", input.display()))?;
    let headers = reader
        .headers()
        .with_context(|| format!("failed to read CSV headers from {}", input.display()))?
        .clone();
    let input_headers: Vec<&str> = headers.iter().collect();
    let template = templates.detect(input_headers.iter().copied());

    // the rows of a wide csv are read as frozen export output only when the
    // bundle beside the file verifies and lists it. a working sheet keeps
    // every required field, whatever its site_id column holds
    let frozen_contract = match template {
        Some(template) if template.filename == "site_evidence_wide.csv" => {
            match export::bundle_membership(input) {
                export::BundleMembership::Verified(contract) => Some(contract),
                export::BundleMembership::NotInBundle => None,
                export::BundleMembership::Unverified(reason) => {
                    summary.warning(
                        None,
                        None,
                        None,
                        format!(
                            "an export manifest sits beside this file but does not verify it ({reason}); it is checked as a working sheet"
                        ),
                    );
                    None
                }
            }
        }
        _ => None,
    };
    // a pow-export-bundle.v2 bundle counts places by site_id: each row
    // carries one, no two rows carry the same one, and each row is a cleared
    // place. a v1 bundle has no site_id column and none of these rules
    let frozen_v2 = frozen_contract == Some(export::BundleContract::V2);
    let mut frozen_site_ids: BTreeMap<String, usize> = BTreeMap::new();

    match template {
        // a wide header of either version for any country's years has
        // already matched the template's shape
        Some(template)
            if templates.wide_shape_matches(&input_headers)
                && template.filename == "site_evidence_wide.csv" => {}
        Some(template) => {
            if let Some(expected) = templates.headers.get(template.filename) {
                if expected.len() != headers.len() {
                    summary.error(
                        None,
                        None,
                        None,
                        format!("{} header count differs from template", template.name),
                    );
                }
                for expected_header in expected {
                    if !headers.iter().any(|header| header == expected_header) {
                        summary.error(
                            None,
                            Some(expected_header),
                            None,
                            format!("missing template column {expected_header}"),
                        );
                    }
                }
            }
        }
        None => {
            if let Some(message) = templates.header_mismatch_message(&input_headers) {
                summary.error(None, None, None, message);
            } else {
                summary.warning(
                    None,
                    None,
                    None,
                    "CSV header does not exactly match a known RA template; applying generic checks only",
                );
            }
        }
    }

    for (index, row) in reader.records().enumerate() {
        let record_number = index + 2;
        let row = row.with_context(|| format!("failed to read CSV record {record_number}"))?;
        summary.records_checked += 1;
        validate_csv_row(
            &headers,
            &row,
            template,
            &vocabularies,
            record_number,
            frozen_contract,
            &mut summary,
        );
        if frozen_v2 {
            let site_id = headers
                .iter()
                .position(|header| header == "site_id")
                .and_then(|index| row.get(index))
                .map(str::trim)
                .unwrap_or_default();
            if site_id.is_empty() {
                summary.error(
                    Some(record_number),
                    Some("site_id"),
                    None,
                    "a frozen bundle row must carry its place's site_id",
                );
            } else if let Some(first) = frozen_site_ids.get(site_id) {
                summary.error(
                    Some(record_number),
                    Some("site_id"),
                    None,
                    format!(
                        "site_id {site_id:?} is already the place of record {first}; a frozen bundle has one row per site_id"
                    ),
                );
            } else {
                frozen_site_ids.insert(site_id.to_owned(), record_number);
            }
        }
    }

    Ok(summary)
}

#[derive(Clone, Copy)]
struct CsvTemplate {
    name: &'static str,
    filename: &'static str,
    required_fields: &'static [&'static str],
}

// the wide evidence header before definition 0.1.7 (no site_id, map_ref,
// per-year v2 columns or definition_sha256), accepted for one release
const LEGACY_WIDE_HEADER: &str = include_str!(
    "../../../docs/templates/ra-historical-site-evidence/site_evidence_wide.pre-0.1.7.csv"
);

// a wide header split into its columns outside the years, in order, and
// each target year with its per-year column suffixes, in order. none when
// a year's columns are not contiguous or the years are not ascending
type WideHeaderShape = (Vec<String>, Vec<(String, Vec<String>)>);

fn wide_header_shape<'a>(headers: impl Iterator<Item = &'a str>) -> Option<WideHeaderShape> {
    let mut outside = Vec::new();
    let mut years: Vec<(String, Vec<String>)> = Vec::new();
    for name in headers {
        let year_part = name.strip_prefix("target_year_").and_then(|rest| {
            let (year, suffix) = rest.split_once('_')?;
            (year.len() == 4 && year.chars().all(|ch| ch.is_ascii_digit()))
                .then(|| (year.to_owned(), suffix.to_owned()))
        });
        match year_part {
            Some((year, suffix)) => match years.last_mut() {
                Some((last, suffixes)) if *last == year => suffixes.push(suffix),
                Some((last, _)) if *last >= year => return None,
                _ => years.push((year, vec![suffix])),
            },
            None => outside.push(name.to_owned()),
        }
    }
    Some((outside, years))
}

const CSV_TEMPLATES: &[CsvTemplate] = &[
    CsvTemplate {
        name: "wide RA evidence",
        filename: "site_evidence_wide.csv",
        required_fields: &[
            "evidence_row_id",
            "country_code",
            "source_dataset_id",
            "source_type",
            "review_status",
            "privacy_flag",
            "licence_flag",
        ],
    },
    CsvTemplate {
        name: "site observations",
        filename: "site_observations.csv",
        required_fields: &["site_observation_id", "source_dataset_id", "review_status"],
    },
    CsvTemplate {
        name: "site lifecycle events",
        filename: "site_lifecycle_events.csv",
        required_fields: &[
            "lifecycle_event_id",
            "source_dataset_id",
            "lifecycle_event_type",
            "review_status",
        ],
    },
    CsvTemplate {
        name: "sources",
        filename: "sources.csv",
        required_fields: &["source_dataset_id", "source_type", "source_title"],
    },
];

struct CsvTemplates {
    headers: BTreeMap<&'static str, Vec<String>>,
}

impl CsvTemplates {
    fn load(template_dir: &Path) -> Result<Self> {
        let mut headers = BTreeMap::new();
        for template in CSV_TEMPLATES {
            let path = template_dir.join(template.filename);
            let mut reader = csv::Reader::from_path(&path)
                .with_context(|| format!("failed to open template {}", path.display()))?;
            let template_headers = reader
                .headers()
                .with_context(|| {
                    format!("failed to read template headers from {}", path.display())
                })?
                .iter()
                .map(str::to_owned)
                .collect();
            headers.insert(template.filename, template_headers);
        }
        Ok(Self { headers })
    }

    fn detect<'a>(
        &'a self,
        headers: impl Iterator<Item = &'a str>,
    ) -> Option<&'static CsvTemplate> {
        let input_headers: Vec<&str> = headers.collect();
        CSV_TEMPLATES
            .iter()
            .find(|template| {
                self.headers.get(template.filename).is_some_and(|expected| {
                    expected.len() == input_headers.len()
                        && expected
                            .iter()
                            .map(String::as_str)
                            .zip(input_headers.iter().copied())
                            .all(|(left, right)| left == right)
                })
            })
            .or_else(|| {
                self.wide_shape_matches(&input_headers)
                    .then(|| &CSV_TEMPLATES[0])
            })
    }

    // a wide evidence header of either contract version (the current
    // template, or the pre-0.1.7 one accepted for one release) for any
    // country's target years: the columns outside the years match the
    // template in order, and every year carries the template's per-year
    // columns in order
    fn wide_shape_matches(&self, input_headers: &[&str]) -> bool {
        let current = self.headers.get("site_evidence_wide.csv");
        let legacy: Vec<String> = LEGACY_WIDE_HEADER
            .trim()
            .split(',')
            .map(str::to_owned)
            .collect();
        let input = wide_header_shape(input_headers.iter().copied());
        let Some(input) = input else {
            return false;
        };
        current
            .into_iter()
            .chain(std::iter::once(&legacy))
            .filter_map(|expected| wide_header_shape(expected.iter().map(String::as_str)))
            .any(|expected| {
                expected.0 == input.0
                    && input.1.iter().all(|(_, suffixes)| {
                        expected.1.first().is_none_or(|(_, want)| want == suffixes)
                    })
                    && (input.1.is_empty() || !expected.1.is_empty())
            })
    }

    fn header_mismatch_message(&self, input_headers: &[&str]) -> Option<String> {
        let input_set: BTreeSet<&str> = input_headers.iter().copied().collect();
        let mut best_match: Option<(&'static CsvTemplate, usize, Vec<String>, Vec<&str>)> = None;

        for template in CSV_TEMPLATES {
            let expected = self.headers.get(template.filename)?;
            let expected_set: BTreeSet<&str> = expected.iter().map(String::as_str).collect();
            let shared_count = input_set.intersection(&expected_set).count();
            let missing: Vec<String> = expected_set
                .difference(&input_set)
                .map(|value| (*value).to_owned())
                .collect();
            let extra: Vec<&str> = input_set.difference(&expected_set).copied().collect();

            if expected.len() == input_headers.len() && missing.is_empty() && extra.is_empty() {
                return Some(format!(
                    "CSV header has the same columns as {} but in a different order; generated map rows must be pasted under the exact template header order",
                    template.name
                ));
            }

            let replace_best = best_match
                .as_ref()
                .is_none_or(|(_, best_count, _, _)| shared_count > *best_count);
            if replace_best {
                best_match = Some((template, shared_count, missing, extra));
            }
        }

        let (template, shared_count, missing, extra) = best_match?;
        let expected_count = self.headers.get(template.filename)?.len();
        if shared_count * 100 < expected_count * 80 {
            return None;
        }

        Some(format!(
            "CSV header appears to be {} but does not match the template exactly; missing columns: {}; extra columns: {}; do not paste or ingest generated rows until the sheet header is restored",
            template.name,
            preview_values(missing.iter().map(String::as_str)),
            preview_values(extra.iter().copied())
        ))
    }
}

fn preview_values<'a>(values: impl Iterator<Item = &'a str>) -> String {
    let collected: Vec<&str> = values.take(6).collect();
    if collected.is_empty() {
        "none".to_owned()
    } else {
        collected.join(", ")
    }
}

struct ControlledVocabularies {
    values: BTreeMap<String, BTreeSet<String>>,
}

impl ControlledVocabularies {
    fn load(path: &Path) -> Result<Self> {
        let mut reader = csv::Reader::from_path(path)
            .with_context(|| format!("failed to open {}", path.display()))?;
        let mut values: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        for row in reader.records() {
            let row = row?;
            let Some(field) = row.get(0).filter(|value| !value.trim().is_empty()) else {
                continue;
            };
            let Some(value) = row.get(1).filter(|value| !value.trim().is_empty()) else {
                continue;
            };
            values
                .entry(field.to_owned())
                .or_default()
                .insert(value.to_owned());
        }
        Ok(Self { values })
    }

    fn vocab_key_for_field<'a>(&self, field: &'a str) -> Option<&'a str> {
        if self.values.contains_key(field) {
            return Some(field);
        }
        if field.starts_with("target_year_") && field.ends_with("_status") {
            return Some("target_year_status");
        }
        if field.ends_with("_date_precision") || field == "date_precision" {
            return Some("date_precision");
        }
        None
    }

    fn is_allowed(&self, field: &str, value: &str) -> bool {
        self.vocab_key_for_field(field)
            .and_then(|key| self.values.get(key))
            .is_some_and(|allowed| allowed.contains(value))
    }
}

fn validate_csv_row(
    headers: &csv::StringRecord,
    row: &csv::StringRecord,
    template: Option<&CsvTemplate>,
    vocabularies: &ControlledVocabularies,
    record_number: usize,
    frozen_contract: Option<export::BundleContract>,
    summary: &mut ValidationSummary,
) {
    let values: BTreeMap<&str, &str> = headers.iter().zip(row.iter()).collect();
    let frozen_member = frozen_contract.is_some();
    let frozen_v2 = frozen_contract == Some(export::BundleContract::V2);

    // a row of a verified frozen bundle's wide csv: the bundle's acceptance
    // rows are its review record and the portal names no source dataset, so
    // those two working-sheet fields are not asked of it (its clearance is
    // still checked in validate_review_flags)
    if let Some(template) = template {
        for field in template.required_fields {
            if frozen_member
                && template.filename == "site_evidence_wide.csv"
                && matches!(*field, "source_dataset_id" | "review_status")
            {
                continue;
            }
            if values
                .get(field)
                .is_none_or(|value| value.trim().is_empty())
            {
                summary.error(
                    Some(record_number),
                    Some(field),
                    None,
                    format!("{field} is required for {}", template.name),
                );
            }
        }
    }

    for (field, raw_value) in &values {
        let value = raw_value.trim();
        if value.is_empty() {
            continue;
        }

        if is_missing_placeholder(value) {
            summary.error(
                Some(record_number),
                Some(field),
                None,
                format!("{value:?} is a placeholder for missing data; leave the cell blank"),
            );
        }

        if vocabularies.vocab_key_for_field(field).is_some()
            && !vocabularies.is_allowed(field, value)
        {
            summary.error(
                Some(record_number),
                Some(field),
                None,
                format!("{value:?} is not in the controlled vocabulary for {field}"),
            );
        }

        if should_parse_partial_date(field) && !is_valid_partial_date(value) {
            summary.error(
                Some(record_number),
                Some(field),
                None,
                format!("{value:?} is not a valid YYYY, YYYY-MM, or YYYY-MM-DD date"),
            );
        }

        if should_parse_timestamp(field) && !is_valid_timestamp_or_date(value) {
            summary.error(
                Some(record_number),
                Some(field),
                None,
                format!("{value:?} is not a valid RFC3339 timestamp or date"),
            );
        }

        if field.ends_with("_probability") {
            match value.parse::<f64>() {
                Ok(probability) if (0.0..=1.0).contains(&probability) => {}
                Ok(probability) => summary.error(
                    Some(record_number),
                    Some(field),
                    None,
                    format!("probability {probability} is outside 0..1"),
                ),
                Err(_) => summary.error(
                    Some(record_number),
                    Some(field),
                    None,
                    format!("{value:?} is not numeric"),
                ),
            }
        }

        if *field == "country_code" && !is_iso2_country_code(value) {
            summary.error(
                Some(record_number),
                Some(field),
                None,
                format!("{value:?} is not an uppercase ISO 3166-1 alpha-2 code"),
            );
        }
    }

    validate_csv_coordinate_pair(&values, record_number, summary);
    validate_review_flags(&values, record_number, frozen_v2, summary);
}

fn validate_csv_coordinate_pair(
    values: &BTreeMap<&str, &str>,
    record_number: usize,
    summary: &mut ValidationSummary,
) {
    let latitude = values
        .get("latitude")
        .map(|value| value.trim())
        .unwrap_or_default();
    let longitude = values
        .get("longitude")
        .map(|value| value.trim())
        .unwrap_or_default();
    if latitude.is_empty() && longitude.is_empty() {
        return;
    }
    if latitude.is_empty() || longitude.is_empty() {
        summary.error(
            Some(record_number),
            Some("latitude"),
            None,
            "latitude and longitude must be supplied together",
        );
        return;
    }

    match latitude.parse::<f64>() {
        Ok(value) if (-90.0..=90.0).contains(&value) => {}
        Ok(value) => summary.error(
            Some(record_number),
            Some("latitude"),
            None,
            format!("latitude {value} is outside -90..90"),
        ),
        Err(_) => summary.error(
            Some(record_number),
            Some("latitude"),
            None,
            format!("{latitude:?} is not numeric"),
        ),
    }
    match longitude.parse::<f64>() {
        Ok(value) if (-180.0..=180.0).contains(&value) => {}
        Ok(value) => summary.error(
            Some(record_number),
            Some("longitude"),
            None,
            format!("longitude {value} is outside -180..180"),
        ),
        Err(_) => summary.error(
            Some(record_number),
            Some("longitude"),
            None,
            format!("{longitude:?} is not numeric"),
        ),
    }
}

// frozen_v2_row: the row belongs to the wide csv of a verified
// pow-export-bundle.v2 bundle, whose rows are cleared places only. a
// working sheet's row may carry a site_id and still record a restriction
// pending review
fn validate_review_flags(
    values: &BTreeMap<&str, &str>,
    record_number: usize,
    frozen_v2_row: bool,
    summary: &mut ValidationSummary,
) {
    let review_status = values
        .get("review_status")
        .map(|value| value.trim())
        .unwrap_or_default();
    // a row of a verified frozen v2 bundle must be cleared for publication
    // whatever its form's review label says
    if frozen_v2_row && review_status != "accepted" {
        match values.get("privacy_flag").map(|value| value.trim()) {
            Some("clear") => {}
            value => summary.error(
                Some(record_number),
                Some("privacy_flag"),
                None,
                format!(
                    "a frozen export row must be cleared for publication, not privacy_flag={:?}",
                    value.unwrap_or_default()
                ),
            ),
        }
        return;
    }
    if review_status != "accepted" {
        return;
    }
    for field in ["privacy_flag", "licence_flag"] {
        match values.get(field).map(|value| value.trim()) {
            Some("clear") => {}
            Some("") | None => summary.warning(
                Some(record_number),
                Some(field),
                None,
                format!("accepted rows should explicitly set {field}=clear"),
            ),
            Some(value) => summary.error(
                Some(record_number),
                Some(field),
                None,
                format!("accepted rows cannot have {field}={value:?}"),
            ),
        }
    }
}

fn should_parse_partial_date(field: &str) -> bool {
    field.ends_with("_date") || field == "retrieval_date"
}

fn is_missing_placeholder(value: &str) -> bool {
    matches!(
        value.trim().to_ascii_lowercase().as_str(),
        "na" | "n/a" | "n.a." | "not applicable"
    )
}

fn should_parse_timestamp(field: &str) -> bool {
    matches!(
        field,
        "extracted_at" | "reviewed_at" | "osm_version_timestamp"
    )
}

fn is_valid_partial_date(value: &str) -> bool {
    if value.len() == 4 && value.chars().all(|ch| ch.is_ascii_digit()) {
        return true;
    }
    if value.len() == 7 {
        let Some((year, month)) = value.split_once('-') else {
            return false;
        };
        return year.len() == 4
            && year.chars().all(|ch| ch.is_ascii_digit())
            && month
                .parse::<u32>()
                .is_ok_and(|month| (1..=12).contains(&month));
    }
    parse_full_date(value).is_some()
}

fn is_valid_timestamp_or_date(value: &str) -> bool {
    DateTime::parse_from_rfc3339(value).is_ok() || is_valid_partial_date(value)
}

fn parse_full_date(value: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(value, "%Y-%m-%d").ok()
}

fn is_iso2_country_code(value: &str) -> bool {
    value.len() == 2 && value.chars().all(|ch| ch.is_ascii_uppercase())
}

fn print_text_summary(summary: &ValidationSummary) -> Result<()> {
    println!("pow validate: {}", summary.input);
    println!("format: {}", summary.format);
    println!("records checked: {}", summary.records_checked);
    println!("errors: {}", summary.errors.len());
    println!("warnings: {}", summary.warnings.len());

    for diagnostic in &summary.errors {
        print_diagnostic("ERROR", diagnostic);
    }
    for diagnostic in &summary.warnings {
        print_diagnostic("WARN", diagnostic);
    }

    Ok(())
}

fn print_diagnostic(kind: &str, diagnostic: &Diagnostic) {
    println!("{}", format_diagnostic(kind, diagnostic));
}

fn print_diagnostic_to_stderr(kind: &str, diagnostic: &Diagnostic) {
    eprintln!("{}", format_diagnostic(kind, diagnostic));
}

fn format_diagnostic(kind: &str, diagnostic: &Diagnostic) -> String {
    let mut parts = Vec::new();
    if let Some(record) = diagnostic.record {
        parts.push(format!("record {record}"));
    }
    if let Some(field) = &diagnostic.field {
        parts.push(format!("field {field}"));
    }
    if let Some(path) = &diagnostic.path {
        parts.push(format!("path {path}"));
    }
    if parts.is_empty() {
        format!("{kind}: {}", diagnostic.message)
    } else {
        format!("{kind} [{}]: {}", parts.join(", "), diagnostic.message)
    }
}

fn print_json_summary(summary: &ValidationSummary) -> Result<()> {
    println!("{}", serde_json::to_string_pretty(summary)?);
    Ok(())
}

fn print_stage_text_summary(summary: &StageSummary) -> Result<()> {
    println!("pow stage: {}", summary.input);
    println!("database: {}", summary.db_path);
    println!("batch id: {}", summary.batch_id);
    println!("format: {}", summary.format);
    println!("sha256: {}", summary.input_sha256);
    println!("bytes: {}", summary.input_bytes);
    println!("records checked: {}", summary.records_checked);
    println!("records stored: {}", summary.records_stored);
    println!("warnings: {}", summary.warnings.len());

    for diagnostic in &summary.warnings {
        print_diagnostic("WARN", diagnostic);
    }

    Ok(())
}

fn print_stage_json_summary(summary: &StageSummary) -> Result<()> {
    println!("{}", serde_json::to_string_pretty(summary)?);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn cited_name_normal_form_and_clergy() {
        assert_eq!(
            rule_normal_form(" REV’D\u{a0}PAT\t EXAMPLE "),
            "rev'd pat example"
        );
        assert_eq!(rule_normal_form("ÄABC"), "Äabc");
        let policy: Value = serde_json::from_str(SCREEN_POLICY).unwrap();
        let rule = &policy["cited_name_rules"]["public_source_cited.v1"];
        for (text, expected) in [
            ("Rev. Pat Example", false),
            ("Fr. Pat Example", true),
            ("Dr Pat Example", false),
        ] {
            let hit = honorific_name_pattern().find(text).unwrap();
            assert_eq!(clergy_match(text, &hit, rule).is_some(), expected);
        }
        for text in ["Rev'd Pat Example.", "(Rev'd Pat Example)"] {
            let hit = honorific_name_pattern().find(text).unwrap();
            assert!(clergy_match(text, &hit, rule).is_some());
        }
        for text in [
            "Rev'd\u{85}Pat Example",
            "Rev'd\u{feff}Pat Example",
            "Rev'd  Pat Example",
            "Rev'd Pat Example\u{85}",
            "Rev'd Pat Example/",
        ] {
            if let Some(hit) = honorific_name_pattern().find(text) {
                assert!(clergy_match(text, &hit, rule).is_none());
            }
        }
        assert!(!quote_contains_name(
            "Rev'd Pat Examples",
            "rev'd pat example"
        ));
        assert!(!quote_contains_name(
            "Rev'd Pat Example-Smith",
            "rev'd pat example"
        ));
    }

    #[test]
    fn cited_name_case_fold_and_whole_name_boundary() {
        let policy: Value = serde_json::from_str(SCREEN_POLICY).unwrap();
        let rule = &policy["cited_name_rules"]["public_source_cited.v1"];
        assert_eq!(recurrence_skeleton("PASTOR GRO\u{1e9e}"), "pastorgross");
        assert_eq!(recurrence_skeleton("Gro\u{df}"), "gross");
        assert_eq!(recurrence_skeleton("AL\u{130}"), "ali");
        assert_eq!(
            recurrence_skeleton("Pat Smith\u{2011}Jones"),
            "patsmithjones"
        );
        assert_eq!(recurrence_skeleton("P\u{e1}t \u{c9}xample"), "patexample");
        assert!(!quote_contains_name("Pastor Pat Example", "pastor pat"));
        assert!(!quote_contains_name(
            "REV'D PAT EXAMPLE",
            "rev'd pat example"
        ));
        for text in [
            "Pastor Pat Example\tSmith",
            "Pastor Pat Example\nSmith",
            "Pastor Pat Example  Smith",
            "Pastor Pat Example J. Smith",
            "Pastor Pat Example.Smith",
            "Pastor Pat Example\u{85}Smith",
            "Pastor Pat Example\t",
            "Pastor Pat Example is here",
            "Pastor Pat Example Dr Jo",
            "Pastor Pat Example ",
            "Pastor Pat Bishop",
            "Pastor Pat de Silva",
            "Pastor Pat van Dijk",
            "Pastor Pat \u{c9}vrard",
            "Pastor Pat \u{100}poro",
            "Pastor Pat Smith\u{2011}Jones",
            "Pastor Pat Example,Smith",
            "Pastor Pat Example. Then",
            "Pastor Pat Jones, Jr.",
            "Pastor Pat St. Example",
            "Pastor Pat Example, \u{c9}vrard",
        ] {
            assert!(parse_name(text, 0, rule).is_none(), "{text:?}");
        }
        for text in [
            "Pastor Pat Example",
            "Pastor Pat Example, the vicar",
            "Pastor Pat Example, Bishop Jo Sample",
            "Pastor Pat Example, 1891",
            "Pastor Pat Example).",
            "Pastor Pat Example;\nnext",
        ] {
            assert_eq!(
                parse_name(text, 0, rule).map(|n| n.end),
                Some(18),
                "{text:?}"
            );
        }
    }

    #[test]
    fn cited_name_parser_detector_mask_and_quote() {
        let policy: Value = serde_json::from_str(SCREEN_POLICY).unwrap();
        let rule = &policy["cited_name_rules"]["public_source_cited.v1"];
        assert_eq!(
            parsed_names("Rev'd Pat Example Dr Jo Sample", rule)
                .iter()
                .map(|n| (n.start, n.end))
                .collect::<Vec<_>>(),
            Vec::<(usize, usize)>::new()
        );
        assert_eq!(
            parsed_names("Rev'd Pat Example Bishop Jo Sample", rule)
                .iter()
                .map(|n| (n.start, n.end))
                .collect::<Vec<_>>(),
            vec![(18, 34)]
        );
        assert_eq!(
            parsed_names("Rev'd Pat Example, Bishop Jo Sample", rule)
                .iter()
                .map(|n| (n.start, n.end))
                .collect::<Vec<_>>(),
            vec![(0, 17), (19, 35)]
        );
        assert!(parsed_names("éRev'd Pat Example", rule).is_empty());
        assert!(parsed_names("Rev'd\u{85}Pat Example", rule).is_empty());
        assert!(parsed_names("Rev'd Pat Jo Lee Example", rule).is_empty());
        assert!(parsed_names("Rev'd Jo", rule).is_empty());
        assert_eq!(
            recurrence_skeleton("Ｐａｔ\u{3000}Ｅｘａｍｐｌｅ"),
            "patexample"
        );
        assert_eq!(recurrence_skeleton("ＲＥＶ’Ｄ\tＰＡＴ"), "revdpat");
        let admission = NameAdmission {
            keys: BTreeSet::from(["rev'd pat example".to_owned()]),
            spans: BTreeMap::from([("claims[0].value".to_owned(), vec![(0, 17)])]),
        };
        assert_eq!(
            mask_declared_spans(
                "Rev'd Pat Example Rev'd Pat Example",
                "dossier.claims[0].value",
                &admission
            ),
            format!("{} Rev'd Pat Example", " ".repeat(17))
        );
        assert_eq!(
            mask_declared_spans(
                "Rev'd Pat Example",
                "dossier.claims[0].quoted_support",
                &admission
            ),
            "Rev'd Pat Example"
        );
        assert_eq!(
            explicit_title_hits("éRev'd Pat Example", rule)
                .iter()
                .map(|n| n.2.as_str())
                .collect::<Vec<_>>(),
            vec!["Rev'd Pat"]
        );
        assert_eq!(
            explicit_title_hits("Rev'd\u{85}Pat Example", rule)
                .iter()
                .map(|n| n.2.as_str())
                .collect::<Vec<_>>(),
            vec!["Rev'd\u{85}Pat"]
        );
        assert!(explicit_title_hits("xRev'd Pat", rule).is_empty());
        assert!(quote_contains_name(
            "(Rev'd Pat Example)",
            "rev'd pat example"
        ));
        assert!(!quote_contains_name(
            "Rev'd Pat Examples",
            "rev'd pat example"
        ));
    }

    fn validators() -> SchemaValidators {
        let schema_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../schemas");
        SchemaValidators::load(&schema_dir).expect("schemas load")
    }

    fn repo_root_path() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
    }

    fn validate_jsonl_fixture(relative_path: &str, mode: ValidationMode) -> ValidationSummary {
        let repo_root = repo_root_path();
        validate_input(
            &repo_root.join(relative_path),
            InputFormat::Jsonl,
            &repo_root.join("schemas"),
            &repo_root.join("docs/templates/ra-historical-site-evidence"),
            mode,
        )
        .expect("validate fixture")
    }

    #[test]
    fn valid_change_event_passes_schema_and_extra_checks() {
        let validators = validators();
        let mut summary = ValidationSummary::new(Path::new("event.json"), "json");
        let event = json!({
            "schema_version": "change-event.v1",
            "event_id": "11111111-1111-1111-1111-111111111111",
            "client_event_id": "ra-batch-1-row-1",
            "event_type": "site_location_corrected",
            "event_intent": "correction",
            "target": {
                "target_type": "site",
                "site_id": "22222222-2222-2222-2222-222222222222"
            },
            "effective": {
                "effective_date": "2018-03-06",
                "date_precision": "day",
                "basis": "source_observation"
            },
            "recorded_at": "2026-05-02T09:00:00Z",
            "source_refs": [{
                "source_ref_type": "evidence_row",
                "evidence_row_id": "row-1",
                "licence_status": "accepted"
            }],
            "review": {
                "review_status": "staged",
                "confidence": 0.9
            },
            "payload_hash": null,
            "payload": {
                "payload_type": "geometry_update",
                "geometry": {
                    "type": "Point",
                    "coordinates": [174.7762, -41.2865]
                },
                "geometry_role": "site_location",
                "geometry_basis": "corrected_coordinate"
            }
        });

        validate_json_record(&event, 1, &validators, &mut summary);
        assert!(summary.errors.is_empty(), "{:#?}", summary.errors);
    }

    #[test]
    fn wrong_payload_type_is_rejected() {
        let validators = validators();
        let mut summary = ValidationSummary::new(Path::new("event.json"), "json");
        let event = json!({
            "schema_version": "change-event.v1",
            "event_id": "11111111-1111-1111-1111-111111111111",
            "client_event_id": "ra-batch-1-row-1",
            "event_type": "site_location_corrected",
            "event_intent": "correction",
            "target": {
                "target_type": "site",
                "site_id": "22222222-2222-2222-2222-222222222222"
            },
            "effective": {
                "effective_date": "2018-03-06",
                "date_precision": "day",
                "basis": "source_observation"
            },
            "recorded_at": "2026-05-02T09:00:00Z",
            "source_refs": [{
                "source_ref_type": "evidence_row",
                "evidence_row_id": "row-1"
            }],
            "review": {
                "review_status": "staged"
            },
            "payload": {
                "payload_type": "denomination_update",
                "denomination_code": "anglican"
            }
        });

        validate_json_record(&event, 1, &validators, &mut summary);
        assert!(!summary.errors.is_empty());
    }

    #[test]
    fn accepted_event_without_payload_hash_is_rejected() {
        let validators = validators();
        let mut summary = ValidationSummary::new(Path::new("event.json"), "json");
        let event = json!({
            "schema_version": "change-event.v1",
            "event_id": "11111111-1111-1111-1111-111111111111",
            "client_event_id": "ra-batch-1-row-1",
            "event_type": "site_status_changed",
            "event_intent": "observed_change",
            "target": {
                "target_type": "site",
                "site_id": "22222222-2222-2222-2222-222222222222"
            },
            "effective": {
                "effective_date": "2018-03-06",
                "date_precision": "day",
                "basis": "source_observation"
            },
            "recorded_at": "2026-05-02T09:00:00Z",
            "source_refs": [{
                "source_ref_type": "evidence_row",
                "evidence_row_id": "row-1"
            }],
            "review": {
                "review_status": "accepted"
            },
            "payload": {
                "payload_type": "status_update",
                "new_status": "closed"
            }
        });

        validate_json_record(&event, 1, &validators, &mut summary);
        assert!(
            summary
                .errors
                .iter()
                .any(|error| error.field.as_deref() == Some("payload_hash"))
        );
    }

    #[test]
    fn worship_function_event_passes_schema_and_extra_checks() {
        let validators = validators();
        let mut summary = ValidationSummary::new(Path::new("event.json"), "json");
        let event = json!({
            "schema_version": "change-event.v1",
            "event_id": "33333333-3333-3333-3333-333333333333",
            "client_event_id": "ra-batch-1-row-2",
            "event_type": "denomination_added",
            "event_intent": "observed_change",
            "target": {
                "target_type": "site",
                "site_id": "22222222-2222-2222-2222-222222222222"
            },
            "effective": {
                "effective_date": "2018-09-01",
                "date_precision": "day",
                "basis": "source_observation"
            },
            "recorded_at": "2026-05-03T09:00:00Z",
            "source_refs": [{
                "source_ref_type": "evidence_row",
                "evidence_row_id": "row-2",
                "licence_status": "accepted"
            }],
            "review": {
                "review_status": "staged",
                "confidence": 0.8
            },
            "taxonomy_version": "denomination-taxonomy.draft",
            "payload_hash": null,
            "payload": {
                "payload_type": "worship_function_update",
                "worship_use_status": "confirmed_worship",
                "denomination_set": ["anglican", "methodist"],
                "purpose_set": ["worship"],
                "target_year_affects": [{
                    "target_year": "2018-09-01",
                    "target_year_status": "present",
                    "worship_use_status": "confirmed_worship",
                    "confidence": 0.8,
                    "basis": "source_observation"
                }]
            }
        });

        validate_json_record(&event, 1, &validators, &mut summary);
        assert!(summary.errors.is_empty(), "{:#?}", summary.errors);
        assert!(summary.warnings.is_empty(), "{:#?}", summary.warnings);
    }

    #[test]
    fn denomination_event_without_taxonomy_version_is_rejected() {
        let validators = validators();
        let mut summary = ValidationSummary::new(Path::new("event.json"), "json");
        let event = json!({
            "schema_version": "change-event.v1",
            "event_id": "33333333-3333-3333-3333-333333333333",
            "client_event_id": "ra-batch-1-row-2",
            "event_type": "denomination_added",
            "event_intent": "observed_change",
            "target": {
                "target_type": "site",
                "site_id": "22222222-2222-2222-2222-222222222222"
            },
            "effective": {
                "effective_date": "2018-09-01",
                "date_precision": "day",
                "basis": "source_observation"
            },
            "recorded_at": "2026-05-03T09:00:00Z",
            "source_refs": [{
                "source_ref_type": "evidence_row",
                "evidence_row_id": "row-2",
                "licence_status": "accepted"
            }],
            "review": {
                "review_status": "staged",
                "confidence": 0.8
            },
            "payload": {
                "payload_type": "worship_function_update",
                "worship_use_status": "confirmed_worship",
                "denomination_set": ["anglican"],
                "target_year_affects": [{
                    "target_year": "2018-09-01",
                    "target_year_status": "present"
                }]
            }
        });

        validate_json_record(&event, 1, &validators, &mut summary);
        assert!(!summary.errors.is_empty());
    }

    #[test]
    fn deep_history_attribute_and_lifecycle_fixtures_pass_validation() {
        for fixture in [
            "docs/examples/revisions/deep-history-attribute-update.jsonl",
            "docs/examples/revisions/deep-history-lifecycle-claim.jsonl",
        ] {
            let summary = validate_jsonl_fixture(fixture, ValidationMode::Staging);
            assert!(
                summary.errors.is_empty(),
                "{fixture}: {:#?}",
                summary.errors
            );
        }
    }

    #[test]
    fn source_reference_without_url_or_archive_ref_is_rejected() {
        let summary = validate_jsonl_fixture(
            "docs/examples/revisions/deep-history-invalid-source-reference.jsonl",
            ValidationMode::Staging,
        );
        assert!(
            summary
                .errors
                .iter()
                .any(|error| error.message.contains("requires either url or archive_ref")),
            "{:#?}",
            summary.errors
        );
    }

    #[test]
    fn inverted_bounded_date_fixture_is_rejected() {
        let summary = validate_jsonl_fixture(
            "docs/examples/revisions/deep-history-invalid-bounded-date.jsonl",
            ValidationMode::Staging,
        );
        assert!(
            summary
                .errors
                .iter()
                .any(|error| error.message.contains("not_earlier_than")),
            "{:#?}",
            summary.errors
        );
    }

    #[test]
    fn sensitive_site_created_stages_but_is_blocked_from_public_export() {
        let fixture = "docs/examples/revisions/deep-history-sensitive-site-created.jsonl";
        let staging = validate_jsonl_fixture(fixture, ValidationMode::Staging);
        assert!(staging.errors.is_empty(), "{:#?}", staging.errors);

        let public_export = validate_jsonl_fixture(fixture, ValidationMode::PublicExport);
        assert!(
            public_export
                .errors
                .iter()
                .any(|error| error.field.as_deref() == Some("display_clearance")),
            "{:#?}",
            public_export.errors
        );
    }

    #[test]
    fn sensitive_site_created_with_display_clearance_passes_public_export() {
        let summary = validate_jsonl_fixture(
            "docs/examples/revisions/deep-history-sensitive-site-cleared.jsonl",
            ValidationMode::PublicExport,
        );
        assert!(summary.errors.is_empty(), "{:#?}", summary.errors);
    }

    #[test]
    fn partial_dates_accept_year_and_month_precision() {
        assert!(is_valid_partial_date("2013"));
        assert!(is_valid_partial_date("2013-09"));
        assert!(is_valid_partial_date("2013-09-01"));
        assert!(!is_valid_partial_date("2013-99"));
        assert!(!is_valid_partial_date("2013-02-31"));
    }

    #[test]
    fn reordered_ra_csv_header_is_rejected() {
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let template_dir = repo_root.join("docs/templates/ra-historical-site-evidence");
        let template_path = template_dir.join("site_evidence_wide.csv");
        let mut reader = csv::Reader::from_path(&template_path).expect("open template");
        let mut headers: Vec<String> = reader
            .headers()
            .expect("read template headers")
            .iter()
            .map(str::to_owned)
            .collect();
        headers.swap(0, 1);

        let input = std::env::temp_dir().join(format!(
            "pow-reordered-header-test-{}.csv",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("clock")
                .as_nanos()
        ));
        fs::write(&input, format!("{}\n", headers.join(","))).expect("write test csv");

        let summary = validate_csv(&input, &template_dir).expect("validate csv");
        assert!(
            summary.errors.iter().any(|error| error
                .message
                .contains("same columns as wide RA evidence but in a different order")),
            "{:#?}",
            summary.errors
        );

        let _ = fs::remove_file(input);
    }

    #[test]
    fn na_placeholders_are_rejected_in_ra_csv() {
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let template_dir = repo_root.join("docs/templates/ra-historical-site-evidence");
        let template_path = template_dir.join("site_evidence_wide.csv");
        let mut reader = csv::Reader::from_path(&template_path).expect("open template");
        let headers: Vec<String> = reader
            .headers()
            .expect("read template headers")
            .iter()
            .map(str::to_owned)
            .collect();
        let mut values = vec![String::new(); headers.len()];
        for (index, header) in headers.iter().enumerate() {
            values[index] = match header.as_str() {
                "evidence_row_id" => "row-001".to_owned(),
                "country_code" => "NZ".to_owned(),
                "source_dataset_id" => "source-001".to_owned(),
                "source_type" => "other".to_owned(),
                "review_status" => "unreviewed".to_owned(),
                "privacy_flag" => "clear".to_owned(),
                "licence_flag" => "needs_review".to_owned(),
                "source_notes" => "N/A".to_owned(),
                _ => String::new(),
            };
        }

        let input = std::env::temp_dir().join(format!(
            "pow-na-placeholder-test-{}.csv",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("clock")
                .as_nanos()
        ));
        fs::write(
            &input,
            format!("{}\n{}\n", headers.join(","), values.join(",")),
        )
        .expect("write test csv");

        let summary = validate_csv(&input, &template_dir).expect("validate csv");
        assert!(
            summary
                .errors
                .iter()
                .any(|error| error.message.contains("placeholder for missing data")),
            "{:#?}",
            summary.errors
        );

        let _ = fs::remove_file(input);
    }

    #[test]
    fn stage_valid_jsonl_batch_writes_sqlite_rows() {
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let input = repo_root.join("docs/examples/revisions/nz-sample-change-events.jsonl");
        let db = std::env::temp_dir().join(format!(
            "pow-stage-test-{}.sqlite",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("clock")
                .as_nanos()
        ));

        let outcome = stage(StageArgs {
            input,
            db: db.clone(),
            schema_dir: repo_root.join("schemas"),
            template_dir: repo_root.join("docs/templates/ra-historical-site-evidence"),
            format: InputFormat::Auto,
            report: ReportFormat::Json,
        })
        .expect("stage succeeds");

        let StageOutcome::Staged(summary) = outcome else {
            panic!("valid batch should stage");
        };
        assert_eq!(summary.records_checked, 1);
        assert_eq!(summary.records_stored, 1);

        let conn = Connection::open(&db).expect("open staged db");
        let batch_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM stage_batches", [], |row| row.get(0))
            .expect("batch count");
        let record_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM stage_records", [], |row| row.get(0))
            .expect("record count");
        assert_eq!(batch_count, 1);
        assert_eq!(record_count, 1);

        let _ = fs::remove_file(db);
    }

    // definition 0.1.7: the wide row's years come from its
    // own headers, unknown and not_assessed years propose nothing, a row with
    // no assessed year is kept with a warning, and the basis passes through
    fn wide_row(fields: &[(&str, &str)]) -> serde_json::Map<String, Value> {
        let mut row = serde_json::Map::new();
        row.insert("evidence_row_id".to_owned(), json!("row-1"));
        row.insert("matched_current_site_id".to_owned(), json!("n123"));
        for (key, value) in fields {
            row.insert((*key).to_owned(), json!(value));
        }
        row
    }

    fn test_batch() -> StagedBatch {
        StagedBatch {
            batch_id: "batch-wide-001".to_owned(),
            input_sha256: "a".repeat(64),
            staged_at: "2026-12-02T00:00:00Z".to_owned(),
        }
    }

    #[test]
    fn v2_wide_rows_are_grouped_by_their_registry_site_id() {
        let present = [("target_year_2023_status", "present")];
        let mut chapel_a = wide_row(&present);
        chapel_a.insert("site_id".to_owned(), json!("osm:node/1"));
        chapel_a.insert("matched_current_site_id".to_owned(), json!("n1"));
        chapel_a.insert("target_year_2018_status".to_owned(), json!("present"));
        chapel_a.insert("target_year_2018_basis".to_owned(), json!("bridged"));
        chapel_a.insert("target_year_2018_gap_years".to_owned(), json!("12"));
        let mut chapel_b = wide_row(&present);
        chapel_b.insert(
            "site_id".to_owned(),
            json!("pow:aaaaaaaaaaaaaaaaaaaaaaaaaa"),
        );
        chapel_b.insert("matched_current_site_id".to_owned(), json!("n1"));
        let mut candidate = wide_row(&present);
        candidate.remove("matched_current_site_id");
        candidate.insert("site_id".to_owned(), json!("candidate:task_9"));
        candidate.insert("candidate_site_id".to_owned(), json!("candidate:task_9"));
        let mut events = Vec::new();
        for (index, row) in [chapel_a, chapel_b, candidate].iter().enumerate() {
            let mut warnings = Vec::new();
            let event = propose_wide_evidence_event(
                &test_batch(),
                index + 1,
                row,
                "2026-12-02T00:00:00Z",
                &mut warnings,
            )
            .expect("a v2 row proposes an event")
            .expect("an assessed year");
            events.push(event);
        }
        assert_eq!(events[0]["target"]["registry_site_id"], json!("osm:node/1"));
        assert_eq!(events[2]["target"].get("matched_current_site_id"), None);
        let keys: Vec<String> = events
            .iter()
            .map(|event| site_key_for_event(event).0)
            .collect();
        assert_eq!(
            keys,
            vec![
                "place:osm:node/1".to_owned(),
                "place:pow:aaaaaaaaaaaaaaaaaaaaaaaaaa".to_owned(),
                "place:candidate:task_9".to_owned(),
            ]
        );
        // a v1 row, with no site_id, is still keyed by its map match
        let mut warnings = Vec::new();
        let v1 = propose_wide_evidence_event(
            &test_batch(),
            4,
            &wide_row(&present),
            "2026-12-02T00:00:00Z",
            &mut warnings,
        )
        .expect("a v1 row proposes an event")
        .expect("an assessed year");
        assert_eq!(site_key_for_event(&v1).0, "matched:n123");
        let schema_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../schemas");
        validate_proposed_events(&events, &schema_dir)
            .expect("v2 events validate against the change-event schema");
        // the bridged year keeps its gap, and each changeset names its
        // place by registry site_id in its serialised output
        let bridged = &events[0]["payload"]["target_year_affects"]
            .as_array()
            .expect("affects")
            .iter()
            .find(|entry| entry["target_year"] == json!("2018-09-01"))
            .expect("the bridged year")
            .clone();
        assert_eq!(
            (bridged["basis"].clone(), bridged["gap_years"].clone()),
            (json!("bridged"), json!(12))
        );
        let proposed: Vec<ProposedEvent> = events
            .iter()
            .enumerate()
            .map(|(index, event)| ProposedEvent {
                record_index: index + 1,
                event: event.clone(),
            })
            .collect();
        let changesets = serde_json::to_value(build_site_changesets(&proposed)).expect("json");
        let by_key = |key: &str| {
            changesets
                .as_array()
                .expect("changesets")
                .iter()
                .find(|changeset| changeset["site_key"] == json!(key))
                .expect("a changeset")
                .clone()
        };
        let chapel = by_key("place:osm:node/1");
        assert_eq!(chapel["registry_site_id"], json!("osm:node/1"));
        assert_eq!(
            by_key("place:pow:aaaaaaaaaaaaaaaaaaaaaaaaaa")["registry_site_id"],
            json!("pow:aaaaaaaaaaaaaaaaaaaaaaaaaa")
        );
        let gap = chapel["target_year_affects"]
            .as_array()
            .expect("affects")
            .iter()
            .find(|entry| entry["target_year"] == json!("2018-09-01"))
            .expect("the bridged year")["gap_years"]
            .clone();
        assert_eq!(gap, json!(12));
    }

    #[test]
    fn one_registry_place_is_one_changeset_with_or_without_a_master_site_uuid() {
        let event = |id: &str, target: Value| {
            json!({
                "event_id": id,
                "event_type": "site_evidence_recorded",
                "recorded_at": "2026-12-02T00:00:00Z",
                "target": target,
                "payload": {}
            })
        };
        let proposed: Vec<ProposedEvent> = [
            event(
                "e1",
                json!({"site_id": "uuid-1", "registry_site_id": "pow:aaaaaaaaaaaaaaaaaaaaaaaaaa"}),
            ),
            event(
                "e2",
                json!({"registry_site_id": "pow:aaaaaaaaaaaaaaaaaaaaaaaaaa"}),
            ),
            event("e3", json!({"site_id": "uuid-2"})),
        ]
        .into_iter()
        .enumerate()
        .map(|(index, event)| ProposedEvent {
            record_index: index + 1,
            event,
        })
        .collect();
        let changesets = serde_json::to_value(build_site_changesets(&proposed)).expect("json");
        let rows: Vec<(Value, Value, Value, Value)> = changesets
            .as_array()
            .expect("changesets")
            .iter()
            .map(|changeset| {
                (
                    changeset["site_key"].clone(),
                    changeset["registry_site_id"].clone(),
                    changeset["site_id"].clone(),
                    changeset["event_count"].clone(),
                )
            })
            .collect();
        assert_eq!(
            rows,
            vec![
                (
                    json!("place:pow:aaaaaaaaaaaaaaaaaaaaaaaaaa"),
                    json!("pow:aaaaaaaaaaaaaaaaaaaaaaaaaa"),
                    json!("uuid-1"),
                    json!(2)
                ),
                (json!("site:uuid-2"), Value::Null, json!("uuid-2"), json!(1)),
            ]
        );
    }

    #[test]
    fn a_registry_place_keeps_its_master_site_uuid_in_either_event_order() {
        let event = |id: &str, target: Value| {
            json!({
                "event_id": id,
                "event_type": "site_evidence_recorded",
                "recorded_at": "2026-12-02T00:00:00Z",
                "target": target,
                "payload": {}
            })
        };
        let proposed = |targets: Vec<Value>| -> Vec<ProposedEvent> {
            targets
                .into_iter()
                .enumerate()
                .map(|(index, target)| ProposedEvent {
                    record_index: index + 1,
                    event: event(&format!("e{}", index + 1), target),
                })
                .collect()
        };
        let registry_only = json!({"registry_site_id": "pow:aaaaaaaaaaaaaaaaaaaaaaaaaa"});
        let with_uuid =
            json!({"site_id": "uuid-1", "registry_site_id": "pow:aaaaaaaaaaaaaaaaaaaaaaaaaa"});
        for targets in [
            vec![registry_only.clone(), with_uuid.clone()],
            vec![with_uuid.clone(), registry_only.clone()],
        ] {
            let events = proposed(targets);
            let changesets = serde_json::to_value(build_site_changesets(&events)).expect("json");
            let changesets = changesets.as_array().expect("changesets");
            assert_eq!(changesets.len(), 1);
            assert_eq!(changesets[0]["site_id"], json!("uuid-1"));
            assert_eq!(
                changesets[0]["registry_site_id"],
                json!("pow:aaaaaaaaaaaaaaaaaaaaaaaaaa")
            );
            assert_eq!(changesets[0]["event_count"], json!(2));
            assert!(merge_site_identifiers(&events).1.is_empty());
        }
        // two master uuids under one registry place: one is kept whatever
        // the order, and the other is reported
        let other_uuid =
            json!({"site_id": "uuid-2", "registry_site_id": "pow:aaaaaaaaaaaaaaaaaaaaaaaaaa"});
        for targets in [
            vec![other_uuid.clone(), with_uuid.clone()],
            vec![with_uuid.clone(), other_uuid.clone()],
        ] {
            let events = proposed(targets);
            let changesets = serde_json::to_value(build_site_changesets(&events)).expect("json");
            assert_eq!(changesets[0]["site_id"], json!("uuid-1"));
            let warnings = merge_site_identifiers(&events).1;
            assert_eq!(warnings.len(), 1);
            assert_eq!(warnings[0].kind, "site_identifier_conflict");
            assert!(warnings[0].message.contains("uuid-2"));
        }
    }

    #[test]
    fn only_a_verified_bundle_member_is_spared_the_working_sheet_fields() {
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let template_dir = repo_root.join("docs/templates/ra-historical-site-evidence");
        let headers: Vec<String> =
            csv::Reader::from_path(template_dir.join("site_evidence_wide.csv"))
                .expect("open template")
                .headers()
                .expect("headers")
                .iter()
                .map(str::to_owned)
                .collect();
        // an ordinary working-sheet row that happens to carry a site_id
        let working = validate_wide(
            "working-site-id",
            &headers,
            &[
                ("evidence_row_id", "row-1"),
                ("site_id", "n701"),
                ("country_code", "NZ"),
                ("source_type", "denominational_directory"),
                ("privacy_flag", "clear"),
                ("licence_flag", "clear"),
            ],
        );
        let missing: Vec<&str> = working
            .errors
            .iter()
            .filter_map(|issue| issue.field.as_deref())
            .collect();
        assert!(
            missing.contains(&"source_dataset_id") && missing.contains(&"review_status"),
            "{missing:?}"
        );

        // a copy of the frozen bundle verifies wherever it sits
        let copy = |label: &str| {
            let dir = std::env::temp_dir().join(format!(
                "pow-frozen-copy-{label}-{}",
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .expect("clock")
                    .as_nanos()
            ));
            fs::create_dir_all(&dir).expect("create dir");
            for entry in fs::read_dir(repo_root.join("schemas/fixtures/pow-export-bundle.v2"))
                .expect("read fixture")
            {
                let entry = entry.expect("entry");
                fs::copy(entry.path(), dir.join(entry.file_name())).expect("copy");
            }
            dir
        };
        let intact = copy("intact");
        let summary =
            validate_csv(&intact.join("site_evidence_wide.csv"), &template_dir).expect("validate");
        assert!(summary.errors.is_empty(), "{:#?}", summary.errors);
        let _ = fs::remove_dir_all(&intact);

        // the frozen row repeated: the bundle no longer verifies, the file
        // is checked as a working sheet, and both validate and stage refuse it
        let repeated = copy("repeated");
        let wide = repeated.join("site_evidence_wide.csv");
        let text = fs::read_to_string(&wide).expect("read wide");
        let row = text.lines().nth(1).expect("a frozen row").to_owned();
        fs::write(&wide, format!("{text}{row}\n")).expect("write wide");
        let summary = validate_csv(&wide, &template_dir).expect("validate");
        assert_eq!(summary.records_checked, 2);
        assert!(!summary.errors.is_empty());
        assert!(
            summary
                .warnings
                .iter()
                .any(|warning| warning.message.contains("checked as a working sheet")),
            "{:#?}",
            summary.warnings
        );
        let db = repeated.join("staging.sqlite");
        let outcome = stage(StageArgs {
            input: wide,
            db,
            schema_dir: repo_root.join("schemas"),
            template_dir: template_dir.clone(),
            format: InputFormat::Auto,
            report: ReportFormat::Text,
        })
        .expect("stage");
        assert!(matches!(outcome, StageOutcome::Rejected(_)));
        let _ = fs::remove_dir_all(&repeated);
    }

    #[test]
    fn the_shipped_frozen_v2_wide_csv_validates_and_stages() {
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let input = repo_root.join("schemas/fixtures/pow-export-bundle.v2/site_evidence_wide.csv");
        let template_dir = repo_root.join("docs/templates/ra-historical-site-evidence");
        let summary = validate_csv(&input, &template_dir).expect("validate");
        assert_eq!(summary.records_checked, 1);
        assert!(summary.errors.is_empty(), "{:#?}", summary.errors);
        let db = std::env::temp_dir().join(format!(
            "pow-stage-frozen-{}.sqlite",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("clock")
                .as_nanos()
        ));
        let outcome = stage(StageArgs {
            input,
            db: db.clone(),
            schema_dir: repo_root.join("schemas"),
            template_dir,
            format: InputFormat::Auto,
            report: ReportFormat::Text,
        })
        .expect("stage");
        let _ = fs::remove_file(&db);
        match outcome {
            StageOutcome::Staged(summary) => assert_eq!(summary.records_stored, 1),
            StageOutcome::Rejected(summary) => panic!("refused: {:#?}", summary.errors),
        }
        // a working-sheet row without a site_id still needs both fields
        let headers: Vec<String> = csv::Reader::from_path(
            repo_root.join("docs/templates/ra-historical-site-evidence/site_evidence_wide.csv"),
        )
        .expect("open template")
        .headers()
        .expect("headers")
        .iter()
        .map(str::to_owned)
        .collect();
        let working = validate_wide(
            "working",
            &headers,
            &[
                ("evidence_row_id", "row-1"),
                ("country_code", "NZ"),
                ("source_type", "denominational_directory"),
                ("privacy_flag", "clear"),
                ("licence_flag", "clear"),
            ],
        );
        let missing: Vec<&str> = working
            .errors
            .iter()
            .filter_map(|issue| issue.field.as_deref())
            .collect();
        assert!(
            missing.contains(&"source_dataset_id") && missing.contains(&"review_status"),
            "{missing:?}"
        );
    }

    #[test]
    fn a_wide_row_with_every_year_not_assessed_proposes_nothing_and_warns() {
        let row = wide_row(&[
            ("target_year_2013_status", "not_assessed"),
            ("target_year_2018_status", "not_assessed"),
            ("target_year_2023_status", "not_assessed"),
        ]);
        let mut warnings = Vec::new();
        let event = propose_wide_evidence_event(
            &test_batch(),
            1,
            &row,
            "2026-12-02T00:00:00Z",
            &mut warnings,
        )
        .expect("no error for an unassessed row");
        assert!(event.is_none());
        assert_eq!(warnings.len(), 1);
        assert!(
            warnings[0]
                .message
                .contains("no target year carries an assessed status")
        );
    }

    #[test]
    fn a_wide_row_reads_its_own_years_skips_unknown_and_keeps_a_bridged_basis() {
        let row = wide_row(&[
            ("target_year_1989_status", "unknown"),
            ("target_year_1999_status", "present"),
            ("target_year_1999_basis", "bridged"),
            ("target_year_2009_status", "not_assessed"),
            ("target_year_2020_status", "absent"),
            ("target_year_2020_basis", "reviewer_confirmed_derivation"),
        ]);
        let mut warnings = Vec::new();
        let event = propose_wide_evidence_event(
            &test_batch(),
            1,
            &row,
            "2026-12-02T00:00:00Z",
            &mut warnings,
        )
        .expect("propose")
        .expect("an event");
        let affects = event
            .pointer("/payload/target_year_affects")
            .and_then(Value::as_array)
            .expect("target_year_affects");
        let years: Vec<&str> = affects
            .iter()
            .filter_map(|a| a["target_year"].as_str())
            .collect();
        assert_eq!(years, ["1999-09-01", "2020-09-01"]);
        assert_eq!(affects[0]["basis"], json!("bridged"));
        assert_eq!(affects[1]["basis"], json!("reviewer_confirmed_derivation"));
        let schema_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../schemas");
        validate_proposed_events(&[event], &schema_dir)
            .expect("the event validates against the change-event schema");
    }

    #[test]
    fn a_wide_row_with_no_basis_keeps_source_observation() {
        let row = wide_row(&[("target_year_2023_status", "present")]);
        let mut warnings = Vec::new();
        let event = propose_wide_evidence_event(
            &test_batch(),
            1,
            &row,
            "2026-12-02T00:00:00Z",
            &mut warnings,
        )
        .expect("propose")
        .expect("an event");
        assert_eq!(
            event.pointer("/payload/target_year_affects/0/basis"),
            Some(&json!("source_observation"))
        );
    }

    #[test]
    fn an_accepted_row_that_is_not_cleared_for_privacy_is_refused() {
        for flag in ["restricted", "needs_review"] {
            let values: BTreeMap<&str, &str> = BTreeMap::from([
                ("review_status", "accepted"),
                ("privacy_flag", flag),
                ("licence_flag", "clear"),
            ]);
            let mut summary = ValidationSummary::new(Path::new("rows.csv"), "csv");
            validate_review_flags(&values, 1, false, &mut summary);
            assert!(
                summary
                    .errors
                    .iter()
                    .any(|error| error.field.as_deref() == Some("privacy_flag")),
                "privacy_flag={flag} must be refused on an accepted row"
            );
        }
        let cleared: BTreeMap<&str, &str> = BTreeMap::from([
            ("review_status", "accepted"),
            ("privacy_flag", "clear"),
            ("licence_flag", "clear"),
        ]);
        let mut summary = ValidationSummary::new(Path::new("rows.csv"), "csv");
        validate_review_flags(&cleared, 1, false, &mut summary);
        assert!(summary.errors.is_empty());
    }

    // writes a one-row csv under the given header, with the fields named
    // set and every other cell blank, and validates it against the templates
    fn validate_wide(
        label: &str,
        headers: &[String],
        fields: &[(&str, &str)],
    ) -> ValidationSummary {
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let template_dir = repo_root.join("docs/templates/ra-historical-site-evidence");
        let values: BTreeMap<&str, &str> = fields.iter().copied().collect();
        let mut writer = csv::Writer::from_writer(Vec::new());
        writer.write_record(headers).expect("header");
        writer
            .write_record(
                headers
                    .iter()
                    .map(|name| values.get(name.as_str()).copied().unwrap_or("")),
            )
            .expect("row");
        let input = std::env::temp_dir().join(format!(
            "pow-wide-{label}-{}.csv",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("clock")
                .as_nanos()
        ));
        fs::write(&input, writer.into_inner().expect("csv bytes")).expect("write csv");
        let summary = validate_csv(&input, &template_dir).expect("validate");
        let _ = fs::remove_file(input);
        summary
    }

    const ACCEPTED_ROW: &[(&str, &str)] = &[
        ("evidence_row_id", "row-1"),
        ("country_code", "NZ"),
        ("source_dataset_id", "ds-1"),
        ("source_type", "denominational_directory"),
        ("review_status", "accepted"),
        ("privacy_flag", "clear"),
        ("licence_flag", "clear"),
    ];

    #[test]
    fn wide_files_of_both_contract_versions_and_any_country_years_validate() {
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let template =
            repo_root.join("docs/templates/ra-historical-site-evidence/site_evidence_wide.csv");
        let current: Vec<String> = csv::Reader::from_path(&template)
            .expect("open template")
            .headers()
            .expect("headers")
            .iter()
            .map(str::to_owned)
            .collect();
        let legacy: Vec<String> = LEGACY_WIDE_HEADER
            .trim()
            .split(',')
            .map(str::to_owned)
            .collect();
        assert!(!legacy.contains(&"site_id".to_owned()));
        // the pre-0.1.7 nz header is still the wide template
        let old = validate_wide("legacy", &legacy, ACCEPTED_ROW);
        assert!(old.errors.is_empty(), "{:#?}", old.errors);
        assert!(old.warnings.is_empty(), "{:#?}", old.warnings);
        // a current row with an unknown year
        let mut fields = ACCEPTED_ROW.to_vec();
        fields.push(("target_year_2018_status", "unknown"));
        let now = validate_wide("current", &current, &fields);
        assert!(now.errors.is_empty(), "{:#?}", now.errors);
        // another country's target years under the current header
        let vanuatu: Vec<String> = current
            .iter()
            .map(|name| {
                name.replace("target_year_2013_", "target_year_1989_")
                    .replace("target_year_2018_", "target_year_1999_")
                    .replace("target_year_2023_", "target_year_2009_")
            })
            .collect();
        let mut fields = ACCEPTED_ROW.to_vec();
        fields.push(("country_code", "VU"));
        fields.push(("target_year_1999_status", "present"));
        let vu = validate_wide("vu", &vanuatu, &fields);
        assert!(vu.errors.is_empty(), "{:#?}", vu.errors);
        assert!(vu.warnings.is_empty(), "{:#?}", vu.warnings);
        // a year missing one of its columns is not the wide template
        let broken: Vec<String> = current
            .iter()
            .filter(|name| name.as_str() != "target_year_2018_basis")
            .cloned()
            .collect();
        let bad = validate_wide("broken", &broken, ACCEPTED_ROW);
        assert!(!bad.errors.is_empty() || !bad.warnings.is_empty());
    }

    #[test]
    fn a_frozen_export_row_that_is_not_cleared_is_refused_whatever_its_review_label() {
        for status in ["", "needs_review", "accepted"] {
            let values: BTreeMap<&str, &str> = BTreeMap::from([
                ("site_id", "osm:node/9000000001"),
                ("review_status", status),
                ("privacy_flag", "restricted"),
                ("licence_flag", "clear"),
            ]);
            let mut summary = ValidationSummary::new(Path::new("site_evidence_wide.csv"), "csv");
            validate_review_flags(&values, 1, true, &mut summary);
            assert!(
                summary
                    .errors
                    .iter()
                    .any(|error| error.field.as_deref() == Some("privacy_flag")),
                "a restricted frozen row with review_status={status:?} must be refused"
            );
        }
        // a working row keeps the old rule, with or without a site_id: only
        // accepted rows are checked
        for site_id in ["", "n701"] {
            let working: BTreeMap<&str, &str> = BTreeMap::from([
                ("site_id", site_id),
                ("review_status", "needs_review"),
                ("privacy_flag", "restricted"),
            ]);
            let mut summary = ValidationSummary::new(Path::new("rows.csv"), "csv");
            validate_review_flags(&working, 1, false, &mut summary);
            assert!(summary.errors.is_empty(), "{:#?}", summary.errors);
        }
    }

    #[test]
    fn a_working_sheet_row_with_a_site_id_may_record_a_restriction_pending_review() {
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let template_dir = repo_root.join("docs/templates/ra-historical-site-evidence");
        let headers: Vec<String> =
            csv::Reader::from_path(template_dir.join("site_evidence_wide.csv"))
                .expect("open template")
                .headers()
                .expect("headers")
                .iter()
                .map(str::to_owned)
                .collect();
        // a complete working row: no bundle sits beside it, so its site_id
        // is a working reference and its restriction awaits review
        let row: &[(&str, &str)] = &[
            ("site_id", "n701"),
            ("evidence_row_id", "row-1"),
            ("country_code", "NZ"),
            ("source_dataset_id", "ds-1"),
            ("source_type", "denominational_directory"),
            ("review_status", "needs_review"),
            ("privacy_flag", "restricted"),
            ("licence_flag", "clear"),
        ];
        let summary = validate_wide("working-restricted", &headers, row);
        assert!(summary.errors.is_empty(), "{:#?}", summary.errors);

        // staging reads it through the same validator
        let dir = std::env::temp_dir().join(format!(
            "pow-working-restricted-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("clock")
                .as_nanos()
        ));
        fs::create_dir_all(&dir).expect("create dir");
        let input = dir.join("site_evidence_wide.csv");
        let values: BTreeMap<&str, &str> = row.iter().copied().collect();
        let mut writer = csv::Writer::from_writer(Vec::new());
        writer.write_record(&headers).expect("header");
        writer
            .write_record(
                headers
                    .iter()
                    .map(|name| values.get(name.as_str()).copied().unwrap_or("")),
            )
            .expect("row");
        fs::write(&input, writer.into_inner().expect("csv bytes")).expect("write csv");
        let outcome = stage(StageArgs {
            input,
            db: dir.join("staging.sqlite"),
            schema_dir: repo_root.join("schemas"),
            template_dir,
            format: InputFormat::Auto,
            report: ReportFormat::Text,
        })
        .expect("stage");
        let _ = fs::remove_dir_all(&dir);
        match outcome {
            StageOutcome::Staged(summary) => assert_eq!(summary.records_stored, 1),
            StageOutcome::Rejected(summary) => panic!("refused: {:#?}", summary.errors),
        }
    }

    #[test]
    fn several_map_matches_for_one_registry_place_are_aliases_not_a_conflict() {
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let template_dir = repo_root.join("docs/templates/ra-historical-site-evidence");
        let headers: Vec<String> =
            csv::Reader::from_path(template_dir.join("site_evidence_wide.csv"))
                .expect("open template")
                .headers()
                .expect("headers")
                .iter()
                .map(str::to_owned)
                .collect();
        // two rows for one registry place, each matched to a different
        // openstreetmap object (a church and its hall, say)
        let place = "pow:aaaaaaaaaaaaaaaaaaaaaaaaaa";
        let mut writer = csv::Writer::from_writer(Vec::new());
        writer.write_record(&headers).expect("header");
        for (row_id, matched) in [("row-1", "n1"), ("row-2", "w2")] {
            let values: BTreeMap<&str, &str> = BTreeMap::from([
                ("site_id", place),
                ("matched_current_site_id", matched),
                ("evidence_row_id", row_id),
                ("country_code", "NZ"),
                ("source_dataset_id", "ds-1"),
                ("source_type", "denominational_directory"),
                ("review_status", "accepted"),
                ("privacy_flag", "clear"),
                ("licence_flag", "clear"),
                ("target_year_2018_status", "present"),
            ]);
            writer
                .write_record(
                    headers
                        .iter()
                        .map(|name| values.get(name.as_str()).copied().unwrap_or("")),
                )
                .expect("row");
        }
        let dir = std::env::temp_dir().join(format!(
            "pow-aliases-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("clock")
                .as_nanos()
        ));
        fs::create_dir_all(&dir).expect("create dir");
        let input = dir.join("site_evidence_wide.csv");
        fs::write(&input, writer.into_inner().expect("csv bytes")).expect("write csv");
        let db = dir.join("staging.sqlite");
        let staged = match stage(StageArgs {
            input,
            db: db.clone(),
            schema_dir: repo_root.join("schemas"),
            template_dir,
            format: InputFormat::Auto,
            report: ReportFormat::Text,
        })
        .expect("stage")
        {
            StageOutcome::Staged(summary) => summary,
            StageOutcome::Rejected(summary) => panic!("refused: {:#?}", summary.errors),
        };
        let events = propose(ProposeArgs {
            batch_id: staged.batch_id.clone(),
            db: db.clone(),
            schema_dir: repo_root.join("schemas"),
            persist: false,
        })
        .expect("propose");
        let derived = persist_proposed_batch(&db, &staged.batch_id, &events).expect("persist");
        let outcome = diff(DiffArgs {
            batch_id: derived,
            db,
            schema_dir: repo_root.join("schemas"),
            report: ReportFormat::Json,
        })
        .expect("diff");
        let _ = fs::remove_dir_all(&dir);
        assert!(
            !outcome
                .warnings
                .iter()
                .any(|warning| warning.kind == "site_identifier_conflict"),
            "{:#?}",
            outcome.warnings
        );
        assert_eq!(outcome.summary.site_count, 1);
        let site = serde_json::to_value(&outcome.sites[0]).expect("json");
        assert_eq!(site["registry_site_id"], json!(place));
        assert_eq!(site["event_count"], json!(2));
        // both refs stay on the place: one as its map match, one as an alias
        assert_eq!(site["matched_current_site_id"], json!("n1"));
        assert_eq!(site["alias_refs"], json!(["w2"]));
    }

    #[test]
    fn propose_site_observation_matches_golden_fixture() {
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let input = repo_root.join("docs/examples/revisions/ra-propose-site-observation.csv");
        let expected =
            repo_root.join("docs/examples/revisions/ra-propose-site-observation.expected.jsonl");
        let db = std::env::temp_dir().join(format!(
            "pow-propose-test-{}.sqlite",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("clock")
                .as_nanos()
        ));

        let records = extract_csv_stage_records(&input).expect("extract fixture records");
        let conn = Connection::open(&db).expect("open temp db");
        initialise_staging_schema(&conn).expect("initialise staging schema");
        conn.execute(
            "INSERT INTO stage_batches (
                batch_id, input_path, input_format, input_sha256, input_bytes,
                staged_at, records_checked, records_stored, error_count,
                warning_count, validation_summary_json, raw_input
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                "batch-test-001",
                input.display().to_string(),
                "csv",
                "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                0_i64,
                "2026-05-03T00:00:00Z",
                records.len() as i64,
                records.len() as i64,
                0_i64,
                0_i64,
                "{}",
                Vec::<u8>::new(),
            ],
        )
        .expect("insert stage batch");
        for record in records {
            let parsed_json = record
                .parsed_json
                .as_ref()
                .map(serde_json::to_string)
                .transpose()
                .expect("serialize parsed json");
            conn.execute(
                "INSERT INTO stage_records (
                    batch_id, record_index, record_kind, raw_record, parsed_json
                ) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    "batch-test-001",
                    record.record_index as i64,
                    record.record_kind,
                    record.raw_record,
                    parsed_json,
                ],
            )
            .expect("insert stage record");
        }

        let events = propose(ProposeArgs {
            batch_id: "batch-test-001".to_owned(),
            db: db.clone(),
            schema_dir: repo_root.join("schemas"),
            persist: false,
        })
        .expect("propose succeeds");
        let expected_events = fs::read_to_string(expected)
            .expect("read expected jsonl")
            .lines()
            .map(|line| serde_json::from_str::<Value>(line).expect("parse expected jsonl"))
            .collect::<Vec<_>>();

        assert_eq!(events, expected_events);

        let _ = fs::remove_file(db);
    }

    fn temp_db_path(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        std::env::temp_dir().join(format!("pow-{label}-{nanos}.sqlite"))
    }

    fn valid_agent_bundle() -> Value {
        let fixture = repo_root_path().join(
            "scripts/agent_research/fixtures/watts-st-martins-loburn-2026-09-09.dossier.json",
        );
        let mut dossier: Value =
            serde_json::from_reader(File::open(fixture).expect("open dossier fixture"))
                .expect("parse dossier fixture");
        let dossier_object = dossier.as_object_mut().expect("dossier object");
        dossier_object.insert(
            "personal_details_quarantine".to_owned(),
            json!({"redacted": true, "item_count": 0, "items": []}),
        );
        dossier_object.insert(
            "provenance".to_owned(),
            json!({"producer": "agent_reader", "ai_generated": true}),
        );
        {
            let claims = dossier_object
                .get_mut("claims")
                .and_then(Value::as_array_mut)
                .expect("claims array");
            // the parish's own website is outside allowlist nz-v1's domains.
            claims.retain(|claim| {
                !claim["source"]["locator"]
                    .as_str()
                    .unwrap_or_default()
                    .contains("anglicanliferangiora.church")
            });
            for claim in claims.iter_mut() {
                let claim_object = claim.as_object_mut().expect("claim object");
                claim_object.remove("value_structured");
                claim_object["reader"]["backend"] = json!("codex");
                claim_object["reader"]["model_id"] = json!("gpt-5.6-luna");
            }
        }
        let dossier_place_ref = dossier_object["place"]["place_ref"]
            .as_str()
            .unwrap_or_default()
            .to_owned();
        let dossier_seed_source = dossier_object["place"]["seed_source"]
            .as_str()
            .unwrap_or_default()
            .to_owned();
        {
            let manifest = dossier_object
                .get_mut("run_manifest")
                .and_then(Value::as_object_mut)
                .expect("run manifest");
            manifest.insert("backend".to_owned(), json!("codex"));
            manifest.insert("model_id_requested".to_owned(), json!("gpt-5.6-luna"));
            manifest.insert("model_id_reported".to_owned(), json!("gpt-5.6-luna"));
            manifest.insert("allowlist_version".to_owned(), json!("nz-v1"));
            let inputs = [
                dossier_place_ref.as_str(),
                manifest["prompt_version"].as_str().unwrap_or_default(),
                "gpt-5.6-luna",
                dossier_seed_source.as_str(),
            ]
            .join("|");
            manifest.insert(
                "idempotency_key".to_owned(),
                json!(sha256_hex(inputs.as_bytes())),
            );
            manifest.insert("started_at".to_owned(), json!("2026-09-11T01:00:00Z"));
            manifest.insert("ended_at".to_owned(), json!("2026-09-11T01:01:00Z"));
            manifest.insert("exit_status".to_owned(), json!("completed"));
        }

        let retained: BTreeSet<String> = dossier_object["claims"]
            .as_array()
            .expect("claims array")
            .iter()
            .filter_map(|claim| claim["claim_id"].as_str().map(str::to_owned))
            .collect();
        dossier_object["status_assessment"]["supporting_claim_ids"]
            .as_array_mut()
            .expect("supporting claim ids")
            .retain(|id| id.as_str().is_some_and(|id| retained.contains(id)));
        let claims = dossier_object
            .get("claims")
            .and_then(Value::as_array)
            .expect("claims array");
        let claim_checks: Vec<Value> = claims
            .iter()
            .map(|claim| {
                let claim_object = claim.as_object().expect("claim object");
                json!({
                    "claim_id": claim_object["claim_id"],
                    "outcome": "supported",
                    "source_url": claim_object["source"]["locator"],
                    "note": "checked",
                    "access_method": "opened"
                })
            })
            .collect();
        let submission_key = sha256_hex(
            dossier["dossier_id"]
                .as_str()
                .unwrap_or_default()
                .as_bytes(),
        );
        json!({
            "schema_version": "agent-review-bundle.v1",
            "submission_key": submission_key,
            "dossier": dossier,
            "review": {
                "schema_version": "agent-review.v1",
                "recommendation": "revise",
                "reasoning": "Advisory review.",
                "claim_checks": claim_checks,
                "cultural_sensitivity": {"flagged": false, "basis": "none"},
                "limitations": []
            },
            "research_run": {
                "backend": "codex",
                "model_requested": "gpt-5.6-luna",
                "model_id_reported": "gpt-5.6-luna",
                "started_at": "2026-09-11T01:00:00Z",
                "ended_at": "2026-09-11T01:01:00Z",
                "duration_seconds": 60,
                "usage": null,
                "raw_trace_sha256": "b".repeat(64),
                "prompt_sha256": "c".repeat(64),
                "cli_version": "test",
                "exit_code": 0,
                "tool_policy_version": "public-web-only.v1"
            },
            "review_run": {
                "backend": "claude",
                "model_requested": "sonnet",
                "model_id_reported": "claude-sonnet-5",
                "started_at": "2026-09-11T02:00:00Z",
                "ended_at": "2026-09-11T02:01:00Z",
                "duration_seconds": 60,
                "usage": null,
                "raw_trace_sha256": "d".repeat(64),
                "prompt_sha256": "e".repeat(64),
                "cli_version": "test",
                "exit_code": 0,
                "tool_policy_version": "public-web-only.v1"
            }
        })
    }

    #[test]
    fn strict_agent_json_rejects_duplicate_keys_and_deep_values() {
        assert!(parse_strict_json(br#"{"a": 1, "a": 2}"#).is_err());
        let mut nested = String::new();
        for _ in 0..=AGENT_REVIEW_MAX_DEPTH {
            nested.push('[');
        }
        nested.push('0');
        for _ in 0..=AGENT_REVIEW_MAX_DEPTH {
            nested.push(']');
        }
        assert!(parse_strict_json(nested.as_bytes()).is_err());
    }

    #[test]
    fn shared_agent_review_regressions() {
        let root = repo_root_path();
        let fixtures = root.join("scripts/agent_research/fixtures");
        let cases: Value =
            serde_json::from_slice(&fs::read(fixtures.join("intake-regressions.json")).unwrap())
                .unwrap();
        for case in cases.as_array().unwrap() {
            let mut bundle: Value = serde_json::from_slice(
                &fs::read(fixtures.join("internal-review-bundle.json")).unwrap(),
            )
            .unwrap();
            for change in case["changes"].as_array().unwrap() {
                let pointer = change[0].as_str().unwrap();
                if let Some(target) = bundle.pointer_mut(pointer) {
                    *target = change[1].clone();
                } else {
                    bundle
                        .as_object_mut()
                        .unwrap()
                        .insert(pointer[1..].to_owned(), change[1].clone());
                }
            }
            let path = temp_db_path("agent-review-regression");
            fs::write(&path, serde_json::to_vec(&bundle).unwrap()).unwrap();
            let report = validate_agent(ValidateAgentArgs {
                input: path.clone(),
                schema: root.join("scripts/agent_research/schemas/agent-review-bundle.v1.json"),
                report: ReportFormat::Json,
            })
            .unwrap();
            fs::remove_file(path).unwrap();
            assert_eq!(
                report.valid,
                case["valid"].as_bool().unwrap(),
                "{}: {:?}",
                case["name"],
                report.errors
            );
        }
        assert_eq!(terminal_safe("bad\u{1b}[2J\rnext"), r"bad\u{1b}[2J\rnext");
    }

    #[test]
    fn cited_name_float_written_span_is_invalid() {
        let root = repo_root_path();
        let mut bundle: Value = serde_json::from_slice(
            &fs::read(root.join("scripts/agent_research/fixtures/internal-review-bundle.json"))
                .unwrap(),
        )
        .unwrap();
        bundle["dossier"]["claims"][0]["value"] = json!("opened 1891 under Rev'd Pat Example");
        bundle["dossier"]["claims"][0]["quoted_support"] =
            json!("built in 1891 under Rev'd Pat Example");
        let claim_id = bundle["dossier"]["claims"][0]["claim_id"].clone();
        bundle["dossier"]["personal_details_quarantine"]["items"] = json!([
            {"kind":"person_name","context_claim_id":claim_id,"admitted_by_rule":"public_source_cited.v1","field":"value","start":18,"end":35},
            {"kind":"person_name","context_claim_id":claim_id,"admitted_by_rule":"public_source_cited.v1","field":"quoted_support","start":20,"end":37}
        ]);
        bundle["dossier"]["personal_details_quarantine"]["item_count"] = json!(2);
        let raw = serde_json::to_string(&bundle).unwrap();
        let changed = raw.replacen("\"start\":18", "\"start\":18.0", 1);
        assert_ne!(raw, changed);
        let integer_path = temp_db_path("agent-cited-name-integer");
        fs::write(&integer_path, &raw).unwrap();
        let integer_report = validate_agent(ValidateAgentArgs {
            input: integer_path.clone(),
            schema: root.join("scripts/agent_research/schemas/agent-review-bundle.v1.json"),
            report: ReportFormat::Json,
        })
        .unwrap();
        fs::remove_file(integer_path).unwrap();
        assert!(integer_report.valid, "{:?}", integer_report.errors);
        let path = temp_db_path("agent-cited-name-float");
        fs::write(&path, changed).unwrap();
        let report = validate_agent(ValidateAgentArgs {
            input: path.clone(),
            schema: root.join("scripts/agent_research/schemas/agent-review-bundle.v1.json"),
            report: ReportFormat::Json,
        })
        .unwrap();
        fs::remove_file(path).unwrap();
        assert!(!report.valid);
    }

    #[test]
    fn agent_bundle_schema_and_semantics_accept_valid_bundle() {
        let path = std::env::temp_dir().join(format!(
            "pow-agent-valid-{}.json",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("clock")
                .as_nanos()
        ));
        fs::write(
            &path,
            serde_json::to_vec(&valid_agent_bundle()).expect("serialise bundle"),
        )
        .expect("write bundle");
        let report = validate_agent(ValidateAgentArgs {
            input: path.clone(),
            schema: repo_root_path()
                .join("scripts/agent_research/schemas/agent-review-bundle.v1.json"),
            report: ReportFormat::Json,
        })
        .expect("validate bundle");
        assert!(report.valid, "{:#?}", report.errors);
        assert!(report.provisional);
        let _ = fs::remove_file(path);
    }

    #[test]
    fn agent_bundle_rejects_unknown_fields_provider_mismatch_and_source_injection() {
        let mut bundle = valid_agent_bundle();
        bundle
            .as_object_mut()
            .expect("bundle object")
            .insert("unknown".to_owned(), json!("ignored"));
        bundle["review_run"]["model_requested"] = json!("evil");
        bundle["review"]["claim_checks"][0]["source_url"] =
            json!("https://user:password@127.0.0.1/?q=$(touch%20/tmp/pow)");
        let mut errors = Vec::new();
        validate_agent_semantics(&bundle, &mut errors);
        assert!(errors.iter().any(|error| error.contains("backend/model")));
        assert!(errors.iter().any(|error| error.contains("credentials")));
        assert!(errors.iter().all(|error| !error.contains("touch")));
        assert!(validate_source_locator("https://example.org/a b").is_err());
    }

    #[test]
    fn agent_bundle_refuses_off_allowlist_hosts_and_unreported_models() {
        // the church-website rule in allowlist nz-v1 is not machine-checkable, so a
        // parish's own domain is refused like any other host outside the listed domains.
        for locator in [
            "https://anglicanliferangiora.church/our-churches",
            "https://www.example-parish.nz/pages/about",
            "https://notanglicanlife.org.nz/",
            "https://www.anglicanlife.org.nz.example.org/",
        ] {
            let mut bundle = valid_agent_bundle();
            bundle["dossier"]["claims"][0]["source"]["locator"] = json!(locator);
            bundle["review"]["claim_checks"][0]["source_url"] = json!(locator);
            let mut errors = Vec::new();
            validate_agent_semantics(&bundle, &mut errors);
            assert!(
                errors
                    .iter()
                    .any(|error| error.contains("not on allowlist nz-v1")),
                "{locator}: {errors:?}"
            );
        }
        let mut subdomain = valid_agent_bundle();
        subdomain["dossier"]["claims"][0]["source"]["locator"] =
            json!("https://WWW.AnglicanLife.org.nz./parish");
        subdomain["review"]["claim_checks"][0]["source_url"] =
            json!("https://WWW.AnglicanLife.org.nz./parish");
        let mut errors = Vec::new();
        validate_agent_semantics(&subdomain, &mut errors);
        assert!(errors.is_empty(), "{errors:?}");

        let mut unknown = valid_agent_bundle();
        unknown["dossier"]["run_manifest"]["allowlist_version"] = json!("nz-v0");
        let mut errors = Vec::new();
        validate_agent_semantics(&unknown, &mut errors);
        assert!(
            errors
                .iter()
                .any(|error| error.contains("allowlist_version"))
        );

        let mut unreported = valid_agent_bundle();
        unreported["dossier"]["run_manifest"]["model_id_reported"] = Value::Null;
        let mut errors = Vec::new();
        validate_agent_semantics(&unreported, &mut errors);
        assert!(
            errors
                .iter()
                .any(|error| error.contains("reported no model id"))
        );
    }

    #[test]
    fn agent_diagnostics_never_copy_keys_or_values_and_digests_are_recomputed() {
        let mut bundle = valid_agent_bundle();
        bundle["review_run"]["usage"] = json!({"tokens": 1, "office@example.org": 2});
        bundle["dossier"]["claims"][0]["claim_id"] = json!("Rev'd Pat Example");
        let mut errors = Vec::new();
        validate_agent_semantics(&bundle, &mut errors);
        let text = errors.join("; ");
        assert!(text.contains("/review_run.usage.<key#0> (key)"), "{text}");
        assert!(
            !text.contains("example.org") && !text.contains("Pat Example"),
            "{text}"
        );

        let mut forged = valid_agent_bundle();
        forged["submission_key"] = json!(sha256_hex(b"office@example.org"));
        forged["dossier"]["run_manifest"]["idempotency_key"] =
            json!(sha256_hex(b"office@example.org"));
        let mut errors = Vec::new();
        validate_agent_semantics(&forged, &mut errors);
        assert!(
            errors
                .iter()
                .any(|error| error.starts_with("/submission_key"))
        );
        assert!(
            errors
                .iter()
                .any(|error| error.starts_with("/dossier/run_manifest/idempotency_key"))
        );
    }

    #[test]
    fn agent_bundle_rejects_invalid_dates_and_external_schema_refs() {
        let mut bundle = valid_agent_bundle();
        bundle["dossier"]["claims"][0]["date_start"] = json!("2024-02-30");
        bundle["dossier"]["claims"][0]["date_end"] = json!("2023");
        bundle["dossier"]["claims"][0]["date_precision"] = json!("day");
        let mut errors = Vec::new();
        validate_agent_semantics(&bundle, &mut errors);
        assert!(
            errors
                .iter()
                .any(|error| error.contains("invalid calendar"))
        );
        bundle["dossier"]["claims"][0]["date_start"] = json!("2024-02-28");
        errors.clear();
        validate_agent_semantics(&bundle, &mut errors);
        assert!(errors.iter().any(|error| error.contains("after date_end")));

        let schema = json!({"$ref": "https://example.com/schema.json"});
        let mut schema_errors = Vec::new();
        collect_external_schema_refs(&schema, "", &mut schema_errors);
        assert_eq!(schema_errors.len(), 1);
    }

    #[test]
    fn agent_bundle_rejects_oversize_input_before_schema_read() {
        let path = std::env::temp_dir().join(format!(
            "pow-agent-large-{}.json",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("clock")
                .as_nanos()
        ));
        fs::write(&path, vec![b' '; AGENT_REVIEW_MAX_BYTES + 1]).expect("write large input");
        let report = validate_agent(ValidateAgentArgs {
            input: path.clone(),
            schema: PathBuf::from("missing-schema.json"),
            report: ReportFormat::Json,
        })
        .expect("validate oversized bundle");
        assert!(!report.valid);
        assert!(report.errors[0].contains("maximum"));
        let _ = fs::remove_file(path);
    }

    fn insert_proposed_events(
        conn: &Connection,
        batch_id: &str,
        parent_batch_id: Option<&str>,
        events: &[Value],
    ) {
        conn.execute(
            "INSERT INTO stage_batches (
                batch_id, input_path, input_format, input_sha256, input_bytes,
                staged_at, records_checked, records_stored, error_count,
                warning_count, validation_summary_json, raw_input, parent_batch_id
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
            params![
                batch_id,
                "<test fixture>",
                "jsonl",
                "0".repeat(64),
                0_i64,
                "2026-05-03T00:00:00Z",
                events.len() as i64,
                events.len() as i64,
                0_i64,
                0_i64,
                "{}",
                Vec::<u8>::new(),
                parent_batch_id,
            ],
        )
        .expect("insert stage batch");
        for (index, event) in events.iter().enumerate() {
            let serialised = serde_json::to_string(event).expect("serialize event");
            conn.execute(
                "INSERT INTO stage_records (
                    batch_id, record_index, record_kind, raw_record, parsed_json
                ) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    batch_id,
                    index as i64,
                    "proposed_event",
                    &serialised,
                    Some(&serialised),
                ],
            )
            .expect("insert stage record");
        }
    }

    #[test]
    fn diff_rejects_worship_function_update_without_target_year_affects() {
        let event = json!({
            "schema_version": "change-event.v1",
            "event_id": "55555555-5555-4555-8555-555555555555",
            "client_event_id": "no-affects-1",
            "event_type": "worship_function_observed",
            "event_intent": "evidence_observation",
            "target": {
                "target_type": "site",
                "site_id": "66666666-6666-4666-8666-666666666666"
            },
            "effective": {
                "effective_date": "2018-09-01",
                "date_precision": "day",
                "basis": "source_observation"
            },
            "recorded_at": "2026-05-03T09:00:00Z",
            "source_refs": [{
                "source_ref_type": "evidence_row",
                "evidence_row_id": "row-1",
                "licence_status": "accepted"
            }],
            "review": {"review_status": "staged"},
            "payload_hash": null,
            "payload": {
                "payload_type": "worship_function_update",
                "worship_use_status": "confirmed_worship"
            }
        });
        let proposed = vec![ProposedEvent {
            record_index: 1,
            event,
        }];
        let err = enforce_target_year_affects(&proposed)
            .expect_err("should reject empty target_year_affects");
        assert!(err.to_string().contains("target_year_affects"));
    }

    #[test]
    fn diff_pipeline_runs_against_multi_denomination_fixture() {
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let fixture = repo_root.join("docs/examples/revisions/nz-multi-denomination.jsonl");
        let raw = fs::read_to_string(&fixture).expect("read fixture");
        let events: Vec<Value> = raw
            .lines()
            .map(|line| serde_json::from_str(line).expect("parse jsonl"))
            .collect();

        let db = temp_db_path("diff-multi-denom");
        let conn = Connection::open(&db).expect("open temp db");
        initialise_staging_schema(&conn).expect("schema init");
        insert_proposed_events(&conn, "diff-test-multi", None, &events);
        drop(conn);

        let outcome = diff(DiffArgs {
            batch_id: "diff-test-multi".to_owned(),
            db: db.clone(),
            schema_dir: repo_root.join("schemas"),
            report: ReportFormat::Text,
        })
        .expect("diff succeeds");

        assert_eq!(outcome.summary.event_count, 2);
        assert_eq!(outcome.summary.site_count, 1);
        let site = &outcome.sites[0];
        assert_eq!(site.site_key, "site:44444444-4444-4444-8444-444444444444");
        let denomination = site
            .denomination_set
            .as_ref()
            .expect("denomination_set transition");
        assert_eq!(
            denomination.previous.as_deref().unwrap_or(&[]),
            ["anglican".to_owned()].as_slice()
        );
        assert_eq!(
            denomination.next,
            vec!["anglican".to_owned(), "methodist".to_owned()]
        );
        let aggregate = outcome
            .target_years
            .get("2018-09-01")
            .expect("2018 aggregate present");
        // One site, two same-year events: site-level aggregate must collapse
        // to a single transition and final-status entry, not double-count.
        assert_eq!(aggregate.affected_sites, 1);
        assert_eq!(
            aggregate.transitions.get("<none> -> present").copied(),
            Some(1)
        );
        assert_eq!(
            aggregate.final_status_counts.get("present").copied(),
            Some(1)
        );

        let _ = fs::remove_file(db);
    }

    #[test]
    fn diff_pipeline_runs_against_use_changed_fixture() {
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let fixture =
            repo_root.join("docs/examples/revisions/nz-use-changed-building-remains.jsonl");
        let raw = fs::read_to_string(&fixture).expect("read fixture");
        let events: Vec<Value> = raw
            .lines()
            .map(|line| serde_json::from_str(line).expect("parse jsonl"))
            .collect();

        let db = temp_db_path("diff-use-changed");
        let conn = Connection::open(&db).expect("open temp db");
        initialise_staging_schema(&conn).expect("schema init");
        insert_proposed_events(&conn, "diff-test-use-changed", None, &events);
        drop(conn);

        let outcome = diff(DiffArgs {
            batch_id: "diff-test-use-changed".to_owned(),
            db: db.clone(),
            schema_dir: repo_root.join("schemas"),
            report: ReportFormat::Text,
        })
        .expect("diff succeeds");

        let site = &outcome.sites[0];
        let worship = site
            .worship_use_status
            .as_ref()
            .expect("worship_use_status transition");
        assert_eq!(worship.previous.as_deref(), Some("confirmed_worship"));
        assert_eq!(worship.next, "not_worship");
        let aggregate_2023 = outcome
            .target_years
            .get("2023-09-01")
            .expect("2023 aggregate");
        assert_eq!(
            aggregate_2023.transitions.get("present -> absent").copied(),
            Some(1)
        );

        let _ = fs::remove_file(db);
    }

    #[test]
    fn propose_persist_creates_derived_batch_readable_by_diff() {
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let csv = repo_root.join("docs/examples/revisions/ra-propose-site-observation.csv");
        let db = temp_db_path("persist-then-diff");
        let records = extract_csv_stage_records(&csv).expect("extract csv records");

        let conn = Connection::open(&db).expect("open temp db");
        initialise_staging_schema(&conn).expect("init schema");
        conn.execute(
            "INSERT INTO stage_batches (
                batch_id, input_path, input_format, input_sha256, input_bytes,
                staged_at, records_checked, records_stored, error_count,
                warning_count, validation_summary_json, raw_input
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                "persist-source-1",
                csv.display().to_string(),
                "csv",
                "1".repeat(64),
                0_i64,
                "2026-05-03T00:00:00Z",
                records.len() as i64,
                records.len() as i64,
                0_i64,
                0_i64,
                "{}",
                Vec::<u8>::new(),
            ],
        )
        .expect("insert source batch");
        for record in records {
            let parsed_json = record
                .parsed_json
                .as_ref()
                .map(serde_json::to_string)
                .transpose()
                .expect("serialise parsed json");
            conn.execute(
                "INSERT INTO stage_records (
                    batch_id, record_index, record_kind, raw_record, parsed_json
                ) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    "persist-source-1",
                    record.record_index as i64,
                    record.record_kind,
                    record.raw_record,
                    parsed_json,
                ],
            )
            .expect("insert source record");
        }
        drop(conn);

        let events = propose(ProposeArgs {
            batch_id: "persist-source-1".to_owned(),
            db: db.clone(),
            schema_dir: repo_root.join("schemas"),
            persist: false,
        })
        .expect("propose succeeds");
        assert!(!events.is_empty());

        let derived =
            persist_proposed_batch(&db, "persist-source-1", &events).expect("persist succeeds");
        assert!(derived.starts_with("proposed_"));

        let outcome = diff(DiffArgs {
            batch_id: derived.clone(),
            db: db.clone(),
            schema_dir: repo_root.join("schemas"),
            report: ReportFormat::Text,
        })
        .expect("diff over derived batch succeeds");
        assert_eq!(outcome.summary.event_count, events.len());
        assert_eq!(
            outcome.summary.parent_batch_id.as_deref(),
            Some("persist-source-1")
        );
        assert!(!outcome.sites.is_empty());
        // Persisted proposed events use one-based record numbering so
        // reviewer-facing record references read 1..N, not 0..N-1.
        let first_record_index = outcome
            .sites
            .iter()
            .flat_map(|site| site.events.iter())
            .map(|summary| summary.record_index)
            .min()
            .expect("at least one event summary");
        assert_eq!(first_record_index, 1);

        let _ = fs::remove_file(db);
    }
}
