# Workflow Script Catalogue

This file documents the script-level functions that matter for the current
research-assistant (RA) and review workflow. It is not a reference for every
helper function in `scripts/`. The aim is to make the data path readable:
source extraction, task generation, Convex seeding, review export, and handoff
to `pow`.

Last reviewed: 2026-08-14.

## Boundary Rule

Scripts may generate source extracts, task seeds, workpacks, manifests, and
review bundles. They should not directly update the master database or public
map products unless the script is explicitly part of a reviewed rebuild path.
Ignored local files under `data/` or `exports/` are cache or handoff artefacts
until they have durable storage and a tracked manifest.

## Current RA And Review Path

```mermaid
flowchart LR
  A["OSM snapshots and current map data"] --> B["build_nz_osm_temporal_candidates.R"]
  B --> C["NZ temporal places-to-check files"]
  C --> D["build_nz_temporal_ra_workpack.R"]
  D --> E["50-row RA workpack CSV"]
  E --> F["build_convex_workpack_seed.py"]
  F --> G["Convex task import payload"]
  G --> H["upsertTasksFromStaticMap"]
  H --> I["RA assignment and review portal"]
  I --> J["Convex export bundle"]
  J --> K["materialise_convex_export.py"]
  K --> L["pow validate, stage, propose, diff, export verify"]
  S["RA spreadsheet CSV"] --> T["build_convex_spreadsheet_submission_seed.py"]
  T --> U["importSubmittedEvidenceDrafts"]
  U --> I
```

## Map Data Transport Scripts

| Script | Main entry point | Purpose | Inputs | Outputs | When to run |
| --- | --- | --- | --- | --- | --- |
| `scripts/build_area_summary_columns.py` | `main()` | Derive a columnar transport file beside each large governed area summary (12 levels on the US, BR, DK, MX, NZ and AU pages), round-trip it against the product, write the two SHA-256 pins into each opted-in page, and write the tracked manifest (generating commit, `manifest_sha256`, supersession of a changed version, previous manifest archived under `docs/manifests/superseded/`). The build refuses to write while the script is uncommitted. `--check` regenerates in memory and fails on any stale file, pin or manifest hash. | The committed `apps/regions/*/data/area_summary_<level>.json` products listed in the script's `TARGETS`; products are never modified. | `apps/regions/*/data/area_summary_<level>.columns.json` (schema `schemas/area-summary-columns.v1.schema.json`), the `summaryColumnsSha256` and `summarySha256` lines in the pages, and `docs/manifests/area-summary-columns.manifest.json`. | After any rebuild of a listed governed summary, and in CI (`--check`). A page opts a level in with `summaryColumns` in its `REGION_CONFIG`. |

## Task And Workpack Scripts

| Script | Main entry point | Purpose | Inputs | Outputs | When to run |
| --- | --- | --- | --- | --- | --- |
| `scripts/build_nz_osm_temporal_candidates.R` | `main()` | Build cleaned annual New Zealand OpenStreetMap (OSM) temporal leads and date-tag places-to-check files. | OSM/ohsome snapshots fetched by the script or cached raw GeoJSON in `data/intermediate/nz_osm_temporal/`; current map index for replacement checks. | Ignored temporal lead files, including candidate rows, date-tag rows, GeoJSON, and manifest-like summaries under `data/intermediate/nz_osm_temporal/`. | After changing OSM temporal rules, snapshot years, target years, date parsing, or the raw snapshot cache. |
| `scripts/build_nz_temporal_ra_workpack.R` | `main()` | Reduce noisy temporal leads to a small reproducible RA workpack with one narrow evidence question per row. | `nz_osm_date_tag_places_to_check.csv` and temporal candidate files from `data/intermediate/nz_osm_temporal/`. | Ignored workpack CSV and summary JSON under `exports/nz_temporal_ra_workpack/`. | Before seeding or refreshing a small curated New Zealand RA assignment. |
| `scripts/build_convex_workpack_seed.py` | `main()` | Convert the curated RA workpack CSV into a Convex task import payload. | Workpack CSV and summary JSON from `exports/nz_temporal_ra_workpack/`. | Ignored JSON payload under `exports/convex-task-seed/`, with deterministic task ids and source context. | Before importing or refreshing `nz-temporal-ra-workpack-001` in Convex. |
| `scripts/build_convex_task_seed.py` | `main()` | Convert the static NZ verification GeoJSON into a broader Convex task import payload. | `apps/regions/nz/data/verification_tasks.geojson`. | JSON payload printed to stdout or written to `--output`. | For broader static-map task seeding, smoke tests, or future full-map imports. Do not use it to replace the curated workpack without a review plan. |
| `scripts/build_convex_spreadsheet_submission_seed.py` | `main()` | Convert an exported RA `site_evidence_wide` CSV into provisional Convex tasks plus submitted evidence drafts. | A project-owned Google Sheet export or compatible CSV using the wide evidence columns. | Ignored JSON payload for `evidence:importSubmittedEvidenceDrafts`. | When an RA or partner spreadsheet should drop into the authenticated review portal rather than remain a separate worksheet. |
| `scripts/build_ra_working_sheet.py` | `main()` | Build a fallback Google Sheets import workbook from the RA evidence templates. | CSV tabs in `docs/templates/ra-historical-site-evidence/`. | Ignored `.xlsx` workbook under `exports/ra-working-sheet/`. | Only when a project-owned spreadsheet fallback, partner handoff, or offline evidence sheet is needed. The normal pilot path is Convex. |

## Review Export Scripts

| Script | Main entry point | Purpose | Inputs | Outputs | When to run |
| --- | --- | --- | --- | --- | --- |
| `scripts/materialise_convex_export.py` | `main()` | Materialise a JSON bundle returned by `exports:getExportBundle` into local files for `pow`. For a frozen `pow-export-bundle.v1` bundle, `export_manifest.json` is written verbatim from `files.export_manifest_json` and every other file's bytes are checked against the manifest's `files[]` before `SHA256SUMS` is written, failing closed and naming the file on any mismatch; the printed summary carries `disposition` when the bundle returned one. | JSON copied from the Convex `getExportBundle` action or query. | Ignored export directory under `exports/convex-roundtrip/<export_batch_id>/`, including `tasks.jsonl`, `task_events.jsonl`, `evidence_drafts.jsonl`, `historical_claims.jsonl`, `review_decisions.jsonl`, `site_evidence_wide.csv`, `export_manifest.json`, `SHA256SUMS`, and, for a bundle carrying them, `evidence_versions.jsonl`, `evidence_head_changes.jsonl`, `task_acceptances.jsonl`, and `review_snapshots.jsonl`. | After a curator creates and freezes a Convex export batch for a reviewed set of tasks. Follow with `pow export verify <output dir>` to check the materialised bundle against its frozen manifest. |
| `scripts/osm_confidence_judgments.mjs` | `main()` | Convert the OSM confidence scorer's signal vectors into `agent-judgment.v1.1` rows (one `registration_confidence` row per in-scope feature, plus `status_assessment`, `location` and, where flagged, `duplicate` rows with provisional categorical confidence under standard 0.4.0). A dry run: it reads two local files and talks to no backend. It requires the data manifest, checks the vector file's hash and every scorer field against it, copies no tag-derived string, and validates every row with the same function the backend uses. `--check` regenerates the committed fixture and fails on a difference. | A signal-vector JSON Lines file and its data manifest (private; kept outside this repository). | One JSON file under `exports/` (git-ignored) with batches of at most 100 rows, the exact arguments of `agentJudgments:ingestDeterministicJudgments`, and the judgment ids. | After a scorer run, to prepare a reviewed import. Running the ingest on a deployment is a data import that needs the project lead's instruction. |

Manifest tooling (`generate_manifest.py`, `validate_manifests.sh`) is kept in the project's private records.

## Agent Research Pilot Scripts

Pilot only (amended 2026-09-11; brief `docs/development/agent-research-pipeline-brief-2026-09-10.md`). Every output is a lead file beside the editions, never a Convex row; nothing here writes to Convex or a live surface. Run with `uv run` from the repository root.

| Script | Main entry point | Purpose | Inputs | Outputs | When to run |
| --- | --- | --- | --- | --- | --- |
| `scripts/agent_research/import_watts_xlsx.py` | `main()` | Convert a collaborator's one-place evidence workbook into an `agent-dossier.v1` file with personal details quarantined (hashes only with `--redact`). | The three-sheet workbook (Summary; Evidence Timeline; Notes); needs `--with openpyxl`. | A dossier JSON; the committed redacted fixture is `fixtures/watts-st-martins-loburn-2026-09-09.dossier.json`. | When a collaborator sends agent output as a spreadsheet. |
| `scripts/agent_research/research_place.py` | `main()` | Run one independent reader (`claude`, `codex`, `openrouter`) over one place and write a dossier with full provenance. | Place reference, name, seed coordinate, country, seed tags; `prompts/researcher.v1.md`; `fixtures/allowlist-nz-v1.json`. | Unredacted dossier under `runs/` (git-ignored) and a redacted copy with `--redact-dir`. | JB-triggered pilot runs only. |
| `scripts/agent_research/validate_dossier.py` | `main()` | Deterministic checks: fetch every locator (robots, one request per second), test the quoted support on the page, compare the candidate coordinate and version chain with the OSM API, compute conservative agreement with all claims retained. Verified, dead, and unresolved locators form a partition; quotation matches establish textual occurrence. | One or more dossiers for one place. | A validation JSON with per-claim rows, per-dossier summaries and the agreement record. | After every reader run; `--no-fetch` for offline tests. |
| `scripts/agent_research/run_pilot.py` | `main()` | Run the pilot set through the readers in parallel, validate, and write the markdown report. | `fixtures/pilot-set.json`. | `reports/<run id>.md`, redacted dossiers and validation files under `reports/<run id>/`. | JB-triggered; reuses completed dossiers by idempotency key unless `--force`. |
| `scripts/agent_research/test_agent_research.py` | `unittest` | Import, schema, quote matching, quarantine, offline validator and agreement tests. | Fixtures in the directory. | Test results. | `uv run python -m unittest discover -s scripts/agent_research -p "test_*.py"` (also runs network-boundary regressions). |

## Supporting Map And Research Scripts

These scripts are important to the wider pipeline, but they are one step away
from the live RA/review loop.

| Script | Main entry point | Purpose | Notes |
| --- | --- | --- | --- |
| `scripts/build_nz_verification_tasks.py` | `main()` | Build static NZ verification-task GeoJSON from current cleaned NZ places. | Feeds the static map and can feed `build_convex_task_seed.py`; task outputs remain provisional. |
| `clean_nz_places.py` (in the project's private records) | `main()` | Apply New Zealand-specific cleaning rules to current place records (private tier since 2026-08-14). | Affects current map data and review queues; preserve audit notes when rules change. |
| `build_nz_review_queue.py` (in the project's private records) | `main()` | Build the New Zealand manual review queue from cleaned records (private tier since 2026-08-14). | Useful for non-temporal cleanup and broad quality review. |
| `build_nz_area_summary.R` (in the project's private records) | `make_indicators()` / `make_visual_layers()` | Build territorial-authority area summaries and map visual layers (private tier since the 2026-07-13 split). | Current place counts are not yet historical target-year counts. |
| `build_us_nhgis_deep_past.R` (in the project's private records) | script entry point | Build United States NHGIS county deep-history products for 1850 to 1936 (private tier since the 2026-07-13 split). | Reads NHGIS extracts held in the project's private records; writes derived public map products. |
| `scripts/extract_global_data.R` | `main()` | Extract global OSM place-of-worship records into country partitions. | R-first replacement for the older permissive global extractor. |
| `scripts/clean_global_places.R` | `main()` | Clean global country partitions with deterministic filtering rules. | Source for global cleaning reference behaviour. |
| `scripts/deduplicate_global_places.R` | `main()` | Deduplicate cleaned global country partitions. | Use after cleaning and before review-queue generation. |
| `scripts/build_global_review_queue.R` | `main()` | Build country-level review queues from cleaned global outputs. | Use to triage weak tags, low-confidence candidates, and ambiguous country records. |
| `scripts/build_region_bboxes.py` | `main()` | Build the border-handoff extent manifest (clustered bounding boxes plus a dissolved, simplified outline per country) from the shipped country boundary files. | Writes `apps/regions/_shared/data/region-bboxes.json`, read by the shared data-map runtime's border-handoff pill. Rerun after launching a country map; the script fails loudly when a page directory and the hub disagree. |
| `scripts/build_region_catalog.py` | `main()` | Build the compact country data-map catalogue from each page's default configuration, shipped payloads, and generated bounding boxes. | Writes `apps/shared/data/region-catalog.json`, including payload hashes, conservative byte estimates, census waves, and three-degree neighbours. Rerun after launching a country map or changing its default payloads. |

## Update Rules

When adding or materially changing a workflow script:

1. Keep the script's command-line help current.
2. Document inputs, outputs, and whether the output is cache, durable storage,
   or a reviewed export.
3. Add or update a manifest when the output may seed Convex, support analysis,
   or appear in reporting.
4. Update this catalogue if the script is part of the RA, review, export, or
   rebuild path.
5. Update `CHANGELOG.md` for collaborator-visible workflow changes.

## Internal agent research pilot

`internal_runner.py` runs public-web research and independent advisory review with Claude Sonnet and Codex Luna. `intake.py validate` checks the resulting bounded JSON bundle; `intake.py submit --deployment dev` sends it to an explicitly enabled development intake route. `pow validate-agent` provides Rust contract validation without staging. See [internal agent review](../development/internal-agent-review.md) for commands, human batch review, authority, and evaluation limits.

`first_pass.py archive`, `verify` and `copy` keep provisional first-pass records in a local content-addressed archive. `first_pass.py submit HASH --store PATH --deployment dev|local` verifies the record's parent graph, screens every record for personal details in its free text and for attribution that disagrees with its dossier's run, and sends each record, parents first, to `firstPassReceipts:ingestFirstPass`, printing the receipts. `first_pass.py restore HASH --store PATH --deployment dev|local` rebuilds the record and its history in a local archive from the backend's receipts and verifies every hash. Both require an explicit deployment selector. See [revisitable agent research](../development/agent-first-passes.md#receipts-in-the-shared-backend).
