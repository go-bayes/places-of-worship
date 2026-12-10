# Data Storage Pipeline

This document defines how generated and contributed data should be stored so
the project can recover from laptop loss, audit sources, and rebuild outputs.

## Core Rule

No important dataset may exist only in a local ignored folder.

Repo-relative paths such as `data/raw/`, `data/intermediate/`,
`data/derived/`, and `exports/` are temporary working files. They are useful
because they keep large, licensed, private, or noisy files out of Git. They are
not durable storage and are not the location of record.

Every dataset that may be used for analysis, review, publication, or future
task generation needs:

1. a temporary working copy for processing only;
2. a durable project-controlled copy outside any personal laptop;
3. a tracked manifest in Git that identifies the durable copy and records
   provenance, checksums, row counts, licence/privacy status, and rebuild
   instructions.

Git stores code, schemas, documentation, and manifests. It should not store
large raw extracts, private source files, or generated intermediate products.

## Storage responsibilities and current status

The project has a configured private Google Cloud Storage archive. Its access instructions and object inventory belong in the private research tier. A reusable dataset still needs its own verified durable URI, source permissions, hashes, and recovery record. Source and dataset copies explicitly admitted to private Git or Git LFS retain their recorded exceptions.

| Record | Storage responsibility | Verification boundary |
| --- | --- | --- |
| Working documents and collaborator edits | Project-controlled Google Drive where familiar shared editing is useful | Export mutable documents to stable bytes before ingestion and hashing. |
| Permitted source editions, research outputs, and rebuild inputs | Configured private project object archive, with authorised Git/LFS exceptions | Record actual object URIs, access restrictions, byte hashes, and verified retrieval in the manifest. |
| Tasks, evidence versions, judgments, and review state | Convex under the maintained review contracts | Server-side permissions and version-bound decisions govern access and mutation. |
| Frozen export files | Convex file storage under the implemented [frozen-export contract](development/frozen-exports.md) | Freeze and retrieval verify stored bytes; the manifest identifies membership and hashes. |
| Accepted events and public products | Governed `pow` processing and versioned release storage or tracked app artefacts | Record accepted-event, reconstruction, and publication evidence independently of export freezing. |

The [human review and occasional release design](development/human-review-and-release.md) permits evidence inspection and review between releases. Retained inspection collections need verified storage references before operational intake. Routine viewing preserves workflow state; freezing export bytes is a later, deliberate operation. An `exported` task identifies the current freeze transition and requires separate processing evidence before it can be described as accepted master data.

The broader export-storage changes proposed in the [lean-storage brief](archive/development/lean-storage-brief-2026-09-12.md) are not in effect. A possible relocation of export bytes is distinct from the existing source archive, and any migration of stored objects is a separate, recorded operation. A source manifest and verified object establish whether a particular source has been archived.

## Current Data Flow And Locations

The diagram and inventory below document the pilot's data flows and dataset-specific storage work. The responsibility table above describes the current hosted storage arrangements. Verify each dataset's current manifest before reuse; an older inventory or local cache path may describe an earlier preservation state.

Both September area summaries use `nz_places_osm_20260901.json`, the 3,422 New Zealand records drawn by the map's place tiles. Each record represents an OpenStreetMap object tagged `amenity=place_of_worship` as at 00:00 UTC on 1 September 2026. Using the same generalised polygons as the June summary and the map, the territorial authority builder assigns 3,417 points.

For statistical areas 2 (SA2s), the builder assigns 3,419 points using the 2023 polygons archived in June 2026, before the project's July generalisation. The map draws the generalised polygons. Generalisation can shift the drawn boundary past a dot that the archived polygons assign to the area. The June archive already reflects the generalisation applied by the Stats NZ service when the project fetched the polygons.

```mermaid
flowchart TD
  OSM1["Current OSM places of worship"] --> Clean1["Project cleaning pipeline"]
  Clean1 --> NZPlaces["apps/regions/nz/data/nz_places.json<br/>committed app data<br/>3,618 portal baseline places"]
  NZPlaces --> Tasks["apps/regions/nz/data/verification_tasks.geojson<br/>committed app data<br/>3,618 verification tasks"]
  Edition["OpenStreetMap edition<br/>1 September 2026"] --> CountedNZ["apps/regions/nz/data/nz_places_osm_20260901.json<br/>3,422 counted places"]
  Edition --> Tiles["NZ place tiles"]
  CountedNZ --> Area["Build the TA area summary"]
  CountedNZ --> SA2["Build the SA2 area summary"]
  SA2Inputs["Stats NZ SA2 religion counts and 2023 polygons before the July generalisation"] --> SA2
  SA2 --> SA2Out["apps/regions/nz/data/area_summary_sa2.json and .csv<br/>6,933 rows: 2,311 areas x 3 census years"]
  SA2Out --> NZMap
  SA2Draw["Generalised 2023 SA2 polygons"] --> NZMap
  Tiles --> NZMap

  Stats1["Stats NZ CEN23_TBT_008<br/>via Aotearoa Data Explorer"] --> TAReligion["apps/regions/nz/data/ta_aggregated_data.json<br/>committed app data<br/>67 territorial authorities"]
  Boundaries["Stats NZ 2025 territorial authority boundaries"] --> TABounds["apps/regions/nz/data/territorial_authorities.geojson<br/>committed app data<br/>67 territorial authorities"]
  TAReligion --> Area
  TABounds --> Area
  Area --> AreaOut["apps/regions/nz/data/area_summary_ta.json and .csv<br/>committed app data<br/>201 rows: 67 areas x 3 census years"]
  AreaOut --> NZMap["NZ map and data page"]

  OSM2["Annual OSM history<br/>2013-2025 snapshots"] --> Temporal["scripts/build_nz_osm_temporal_candidates.R"]
  Temporal --> TempFiles["data/intermediate/nz_osm_temporal/<br/>temporary working files<br/>not committed and not durable"]
  TempFiles --> Promote["Next required action:<br/>copy to project-owned storage,<br/>hash files, commit a file record"]
  Promote --> Workpacks["Curated places to check<br/>for assigned workpacks"]
  Workpacks --> Convex["Convex shared task list<br/>assignments, status,<br/>evidence drafts"]
  Nominate["Nominate missing PoW<br/>provisional candidate task<br/>not a map write"] --> Convex
  Convex --> Review["Authenticated review portal<br/>accept, reject, defer,<br/>request more evidence"]
  Review --> Bundle["Frozen reviewed export bundle<br/>manifest, CSV/JSONL,<br/>review decisions"]
  Bundle --> Pow["pow validation, staging,<br/>proposal, diff, replay"]
  Pow --> Outputs["Reviewed map and research outputs"]
```

Release currently works item by item. A reviewer's decision binds to the exact evidence version reviewed, the principal investigator then accepts each item individually, and only accepted (`pi_accepted`) tasks enter a frozen export for governed `pow` processing. The [content-addressed review contract](development/content-addressed-review.md) specifies the replacement: reviewer acceptance into a transparent export queue, return to review, and explicit batch release by the principal investigator before governed `pow` processing. Per-item acceptance remains the release procedure until that replacement is implemented and tested.

### Current Data Inventory

| Data source                                                                             | Script or path that created it                                                                                                               | Where it is now                                                                                                                                         | Current status                                                                                                                                                                                                                                                                                                     | Next action                                                                                                                                                                   |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New Zealand contributor portal baseline | Project OSM cleaning pipeline | `apps/regions/nz/data/nz_places.json` and `apps/regions/nz/data/verification_tasks.geojson` | The portal uses the 3,618-place baseline and the verification tasks. The baseline manifest records the source gaps. | Recover the raw and intermediate source records if they become available. |
| Global OSM country extracts and cleaned country files                                   | `scripts/extract_global_data.R`, `scripts/normalize_global_places.R`, `scripts/clean_global_places.R`, `scripts/deduplicate_global_places.R` | Ignored working files under `data/raw/`, `data/global/`, and `data/intermediate/global/`                                                                | Not committed and not durable. These files may exist in a working checkout, but they are not the project record.                                                                                                                                                                                                   | Do not cite or give these files to collaborators until the relevant partitions are copied to project-owned storage and described by file records.                             |
| New Zealand annual OSM history, 2013-2025                                               | `scripts/build_nz_osm_temporal_candidates.R`                                                                                                 | temporary working files under `data/intermediate/nz_osm_temporal/`; durable archives in project Google Drive; tracked manifests under `docs/manifests/` | Raw OSM/ohsome snapshots are stored separately from the generated places-to-check archive. The first strict national run produced 4,777 year-difference rows and cleaned snapshot counts of 775 for 2013, 2,012 for 2018, 3,335 for 2023, and 3,350 for 2025. A later cached run produced 1,438 OSM date-tag rows. | Cite the raw-source manifest when rebuilding from OSM snapshots, and cite the places-to-check manifest before importing selected rows into Convex or assigning them to an RA. |
| Stats NZ religious-affiliation counts by territorial authority for 2013, 2018, and 2023 | `build_ta_aggregated_from_cen23_tbt.R` (in the private research tier)                                                                            | `apps/regions/nz/data/ta_aggregated_data.json`; archived official extract at `archive/statsnz-cen23-tbt-ta-religion/`; superseded Figure.NZ fallback at `archive/stats_nz_religious_affiliation_by_ta.csv` | Committed app data used by `area_summary_ta.json`. The builder reads the official Stats NZ CEN23_TBT_008 v1.0 extract retrieved through Aotearoa Data Explorer on 2026-07-18, verifies its 69-area by 13-variable by three-year cube, and emits the 67 shipped territorial authorities under CC BY 4.0. On 2026-07-18 the official extract superseded the Figure.NZ bridge and fallback CSV. | Refresh through Aotearoa Data Explorer, archive and hash the selected extract, then rebuild with the private pipeline script and update the TA product manifest.                |
| Stats NZ 2025 territorial authority boundaries                                          | Boundary metadata under `archive/statsnz-territorial-authority-2025-SHP/`; processed app output under `apps/regions/nz/data/`                | `apps/regions/nz/data/territorial_authorities.geojson`                                                                                                  | Committed app data used for area assignment and land-area density calculations. `manifest:nz-census-religion:nz:2013-2023:ta` records the file hash, 67-feature count, join-key digest, official layer, and licence; the original download and transformation chain remain unverified.                                                                                                | Preserve any recovered source archive or transformation record and update the manifest warning; do not reconstruct missing provenance from file dates.                       |
| NZ territorial-authority area summary | `build_nz_area_summary.R` | `apps/regions/nz/data/area_summary_ta.json` and `apps/regions/nz/data/area_summary_ta.csv` | Uses `nz_places_osm_20260901.json` and Stats NZ Census religion denominators for 2013, 2018, and 2023. The same place count appears in each census year. | Rebuild when the counted places or census inputs change. |
| Stats NZ religious-affiliation counts by SA2 for 2013, 2018, and 2023                   | `scripts/fetch_nz_sa2_census_religion.R`                                                                                                     | Long extract and manifest under `archive/statsnz-2023-census-totals-sa2/`; generalised boundaries at `apps/regions/nz/data/sa2_2023.geojson`            | Committed source extract from the Stats NZ "2023 Census totals by topic for individuals by SA2" feature service (CC BY 4.0, retrieved 2026-06-13). Counts are rr3-rounded with -999 marking suppressed cells; 2013 and 2018 counts are Stats NZ's own concordance onto 2023 SA2 boundaries.                       | Re-run the fetch script for refreshes; the manifest records service URL, licence, and retrieval date.                                                                         |
| NZ statistical area 2 (SA2) summary | `build_nz_area_summary_sa2.R` | `apps/regions/nz/data/area_summary_sa2.json` and `apps/regions/nz/data/area_summary_sa2.csv` | Assigns places to 2,311 areas using the polygons before the July generalisation. Rows with suppressed denominators or denominators below 100 have quality flags. The map loads the derived columnar JSON and draws the generalised polygons. | Set `POW_SA2_ASSIGNMENT_BOUNDARY` to the path of the archived polygons. Regenerate the columnar JSON and update its pins after a rebuild. |
| Older demographic demo files (removed 2026-06-13)                                       | Older scripts such as `scripts/fetch_age_gender_nz.R`, `scripts/fetch_ethnicity_density_nz.R`, and related fetch scripts                     | Removed from the working tree; recoverable from git history before commit `2026-06-13`                                                                  | The unverifiable legacy/demo files (`*_static.json`, `religion.json`, `demographics.json`, and the 2018 `sa2.geojson`) were removed under this table's audit-or-remove action once the provenance-recorded SA2 extract superseded them.                                                                            | None; re-fetch through documented sources if any variable is needed again.                                                                                                    |
| Vanuatu province and area-council boundaries with place-of-worship density                | `scripts/build_vu_area_scaffold.R`                                                                                                          | `apps/regions/vu/data/adm1_2020.geojson`, `adm2_2020.geojson`, and `area_summary_adm1/adm2.json`; manifests at `archive/geoboundaries-vut/` and `archive/osm-vu-pow/` | Committed app data used by the Vanuatu research map. Boundaries from geoBoundaries gbOpen (ADM1 ODbL, ADM2 CC BY 3.0 IGO), pinned to release `9469f09`. Place-of-worship density (OSM `amenity=place_of_worship`, ODbL; 214 points, 2026-06-13) is computed live: geodesic land area and point-in-polygon counts per area, repeated across census years 2009 and 2020. Religion values stay null. | Drop per-area 2009/2020 religious-affiliation counts into the summary rows (no schema change); the 2020 VNSO provincial tables are PDF-only. Re-run the script to refresh the OSM density. |
| Vanuatu OSM places of worship                                                           | `scripts/build_vu_area_scaffold.R` (Overpass)                                                                                              | `archive/osm-vu-pow/pow_vu.json` and `pow_vu_manifest.json`                                                                                             | Source extract for the density metric: `amenity=place_of_worship` in Vanuatu via Overpass (ODbL). In Vanuatu this includes some nakamals (kava meeting houses) alongside churches, so the metric is "places of worship as OSM records them".                                                                       | Refresh with the build script; widen or filter the OSM query if a stricter church-only definition is wanted.                                                                  |

The immediate answer to "where did it go?" is therefore:

- the current NZ map data and first NZ Census-linked area summary went into
  committed app files under `apps/regions/nz/data/`;
- the annual OSM history run went into ignored temporary working files under
  `data/intermediate/nz_osm_temporal/`; and
- older global and raw OSM files under `data/` are also ignored working files
  unless and until a file record points to a durable project-owned copy.

### Current Action Checklist

Use this checklist for the files we already have:

```mermaid
flowchart TD
  A["Existing data file"] --> B{"Is it under<br/>apps/regions/nz/data/?"}
  B -->|yes| C{"Does the public map<br/>or data page use it?"}
  C -->|yes| D["Keep committed for now<br/>add or improve source file records<br/>before publication-grade use"]
  C -->|no or demo only| E["Audit later<br/>remove, rebuild, or label as demo"]
  B -->|no| F{"Is it under ignored<br/>data/raw, data/global,<br/>or data/intermediate?"}
  F -->|yes| G{"Will we use it for RA tasks,<br/>analysis, reporting,<br/>or map products?"}
  G -->|yes| H["Promote before use<br/>project-owned storage,<br/>SHA-256 hashes,<br/>row/feature counts,<br/>tracked file record"]
  G -->|no| I["Leave as disposable<br/>temporary working files"]
  F -->|no| J{"Is it RA or collaborator evidence?"}
  J -->|yes| K["Project Google Drive for files<br/>Convex shared task list for status<br/>review portal decisions<br/>export bundle to pow"]
  J -->|no| L["Decide owner and storage<br/>before relying on it"]
```

## Storage Tiers

### Tier 0: Temporary Working Files

Purpose:
temporary processing, inspection, and smoke testing.

Examples:

- `data/raw/...`
- `data/intermediate/...`
- `data/derived/...`
- `exports/...`

Rules:

- Treat as disposable.
- Never cite a local-only file as the source of a map or analysis product.
- Do not ask RAs or collaborators to depend on a local path.
- Do not treat the repository checkout or any personal laptop as the durable
  location for project data.
- Promote or discard local outputs promptly after inspection.
- Record local paths only as optional `local_cache_hint` values in file
  records, never as `durable_files`. The field name is technical; it means
  "where this script happened to write temporary working files."

### Tier 1: Project Working Store

Purpose:
near-term resilience for pilot data and collaborator handoff.

Default:
project-controlled Google Drive, using stable folders and file IDs. Until a
folder is created, use this intended hierarchy in planning and manifests:

- `Places of Worship/Data/raw/<country>/<dataset>/<retrieval_date>/`
- `Places of Worship/Data/intermediate/<country>/<dataset>/<run_id>/`
- `Places of Worship/Data/review/<country>/<review_batch_id>/`
- `Places of Worship/Data/exports/<country>/<dataset_version_id>/`

Examples:

- RA working Sheets.
- exported RA session JSON.
- church-body spreadsheets or PDFs supplied for review.
- first-pass generated candidate CSV/GeoJSON files that need project review.

Rules:

- Use project-owned files or folders, not a collaborator's personal copy, when
  the file becomes project evidence.
- Preserve original uploads separately from edited derivatives.
- Record the Drive file ID or URL in a tracked manifest.
- Export native Google Sheets to a stable file format before ingestion.
- Do not rely on Drive alone for accepted or published master outputs.

### Tier 2: Durable Archive And Staging

Purpose:
longer-term storage for immutable raw snapshots, reviewed exports, media
quarantine, and rebuild inputs.

The configured private Google Cloud Storage archive holds authorised source and research objects. Follow its private access instructions and record each dataset's actual object references. PostgreSQL/PostGIS remains an option when live geospatial queries justify a database. Frozen Convex export files follow the distinct implemented contract in [storage responsibilities](#storage-responsibilities-and-current-status).

The following paths illustrate the country and version partitions for a dataset. Manifests must identify actual object addresses and preserve existing archive prefixes. Adapting an example layout is a design task; relocating stored objects requires an authorised migration.

- `gs://<project-bucket>/raw/<country>/<dataset>/<retrieval_date>/...`
- `gs://<project-bucket>/intermediate/<country>/<dataset>/<run_id>/...`
- `gs://<project-bucket>/accepted/<country>/<dataset_version_id>/...`
- `gs://<project-bucket>/public/<country>/<dataset_version_id>/...`

The private storage instructions identify the project archive and its access process. Select the authorised destination for the dataset, verify the stored bytes, and record the resulting URI in the manifest. Restricted object addresses and access details remain in the private tier.

Rules:

- Store immutable snapshots under dated keys.
- Never overwrite a dated object. Supersede it with a new version and manifest.
- Keep private or restricted source material out of public buckets.
- Use signed or role-restricted access for non-public artefacts.
- Accepted exports must still pass through the `pow` validation/replay path
  before changing public maps or density products.

## Storage Decision Tree

Use this decision tree before creating accounts, buckets, folders, or database
tables:

```mermaid
flowchart TD
  A["New data or service need"] --> B{"Do several people need to see<br/>the same task status?"}
  B -->|yes| C["Convex pilot<br/>shared online task map/list,<br/>evidence drafts, nominated candidates,<br/>review portal decisions,<br/>export bundle to pow"]
  B -->|no| D{"Is this a file we may use again?"}
  D -->|small file people inspect or edit| E["Project Google Drive<br/>stable file IDs, original uploads,<br/>export native files before hashing"]
  D -->|large file or rebuild input| F["Google Cloud Storage<br/>private bucket, stable cloud path,<br/>checksums, file record, access roles"]
  D -->|no| G{"Is this approved research data<br/>or a public map/download?"}
  G -->|yes| H["Validation/rebuild path<br/>approved changes, hashes,<br/>change summary, rebuilt outputs"]
  G -->|needs live spatial searches| I["PostgreSQL/PostGIS or Cloud SQL<br/>defer until files plus Convex<br/>are not enough"]
  G -->|no| J["Temporary working files only<br/>disposable, ignored, not cited"]
```

Provider actions should follow the smallest durable choice that protects the
data:

- Use Convex for live task coordination when more than one person needs shared
  task status, assignment, provisional closure, candidate nomination, evidence
  drafts, review decisions, or reviewer export bundles.
- Use project Google Drive for near-term working evidence when collaborators
  need familiar access and files are still being inspected or cleaned.
- Use Google Cloud Storage when the data are immutable, large, needed for
  rebuilds, or too important to depend on Drive alone.
- Add PostgreSQL/PostGIS only when a service needs durable geospatial queries
  that static files, manifests, and Convex exports cannot provide.
- Keep accepted events, accepted diffs, and rebuilt public products outside the
  online task map/list; they belong to the `pow` validation, review, replay,
  and file-record contracts.
- Every durable choice must name a non-local project-controlled location:
  Drive file ID/folder ID, cloud storage path, or database name.
  A personal-machine path can appear only as a disposable cache hint.

Before enabling any paid service or bucket, check pricing for the relevant
cost drivers rather than relying on a copied estimate: user seats, storage
volume, object operations, backend actions/functions run, database size,
backups, bandwidth, download/transfer costs, logging, monitoring, and support.

### Convex Pricing Snapshot

Checked against `https://www.convex.dev/pricing` on 2026-05-07. Recheck the
page before enabling a paid hosted deployment.

For the current one-RA New Zealand pilot, Convex looks suitable as a low-cost
coordination service if it stores task status, draft evidence, comments, and
reviewer downloads only. The pricing page currently lists:

- Free and Starter for personal projects and prototypes, with 1-6 developers.
  The listed included resources include 1 million function calls per month, 0.5
  GB database storage, 1 GB file storage, 20 GB-hours action compute, 1 GB
  database I/O, and 1 GB data egress. Pay-as-you-go unit prices are listed for
  Starter usage beyond included resources.
- Professional at $25 per developer per month, with 1-20 developers. This adds
  production features we may care about later: log streaming, exception
  reporting, daily backups, custom domains, email support, and higher included
  resource amounts.
- Business and Enterprise at a $2,500 monthly minimum, which is outside the
  pilot unless institutional requirements later demand enterprise controls.

Operational implication:
start the hosted pilot on Free/Starter if the account and collaborator model
fits. Move to Professional only when daily backups, log streaming, exception
reporting, support, or usage limits make that worthwhile. Do not use Convex as
the durable store for raw OSM snapshots, annual history outputs, media, or
accepted master data; those still need project-owned storage, file records, and
the `pow` review/rebuild path.

## Minimum Manifest

Each durable dataset needs a small tracked manifest. The manifest should live in
Git under a documentation or manifest folder, while the data files live in the
working store or durable archive.

Required fields:

- `manifest_id`: stable identifier for this manifest.
- `dataset_id`: stable identifier for the dataset or run.
- `dataset_role`: code label for the file's stage. Current validator values
  are `raw_source`, `intermediate_lead` (a generated list of places to check,
  not accepted evidence), `staged_evidence`, `accepted_export`, or
  `public_product`.
- `country_code`: ISO country code where applicable.
- `created_at`: UTC timestamp.
- `created_by`: person, script, or service.
- `pipeline_commit`: Git commit used to generate the file, when applicable.
- `source`: provider, source URL, retrieval date, licence, and citation.
- `durable_files`: cloud storage path or Drive file ID, format, byte size, SHA-256,
  row count or feature count, and privacy/licence status.
- `local_cache_hint`: optional repo-relative path to temporary working files for
  regeneration or inspection. This is only a hint, not a storage location or
  recovery record.
- `validation`: command run, result, warnings, and whether the file is accepted
  for downstream use.
- `downstream_status`: whether the data is a generated list of places to check,
  staged, accepted, exported, or superseded.

The tracked manifest is the recovery handle. If the laptop dies, a maintainer
should be able to use the manifest to find the durable files, verify their
checksums, and rerun the relevant pipeline.

## Versioning And Hashing

Hashing is part of the storage contract, not a later verification step. The
global pipeline will eventually contain millions of sites and many country,
year, and processing-stage partitions, so version identifiers must be stable,
machine-readable, and cheap to compare.

### Identifier Levels

Use three related identifiers:

- `dataset_id`: stable logical dataset name, such as
  `osm-pow:nz:2025-09-01:cleaned` or `osm-pow:global:2025-09-01:raw`.
- `dataset_version_id`: immutable version of that dataset, formed from the
  `dataset_id` plus a short manifest hash, for example
  `osm-pow:nz:2025-09-01:cleaned:4f8a91c2d3aa`.
- `manifest_id`: stable manifest record for the run, usually matching the
  `dataset_version_id` with a `manifest:` prefix.

The `dataset_id` is human-facing and can be reused when a dataset is superseded.
The `dataset_version_id` and `manifest_id` are immutable.

### Required Hashes

Each manifest must record:

- `sha256` for every durable file, computed from the exact bytes that would be
  downloaded or restored;
- `manifest_sha256`, computed from a canonical JSON representation of the
  manifest with `manifest_sha256` itself set to `null`;
- input hashes for source files, raw exports, or previous-stage manifests;
- output hashes for each generated partition;
- the Git commit and command or parameters used to generate the outputs.

Native Google Sheets, Docs, or Slides are not hashable as live mutable objects.
Before ingestion, export them to a stable file format such as CSV, TSV, XLSX,
JSON, or PDF, then hash the exported bytes and record the Drive file ID plus the
export MIME type.

### Hash Timing

Hash at these boundaries:

1. immediately after downloading or exporting a source file;
2. after writing each raw snapshot;
3. after each normalise, clean, deduplicate, review-queue, or export stage;
4. after copying or uploading to durable storage, using the durable bytes where
   possible;
5. before any accepted dataset changes a public map, density product, or master
   rebuild.

If a file is compressed, hash the stored compressed bytes and record the
compression format. If downstream code needs the uncompressed record stream, add
an optional `content_sha256` for a canonical uncompressed representation.

### Global Partitioning

Global data should be partitioned before it becomes large enough to be awkward:

- by `dataset_family`, for example `osm-pow`;
- by snapshot date, using the fixed annual anchor where applicable;
- by pipeline stage: `raw`, `normalised`, `cleaned`, `deduplicated`,
  `review_queue`, `accepted`, or `public`;
- by `country_code` for country products;
- by tile or grid only when country partitioning is too coarse for review or
  map serving.

Each country partition needs its own file hashes and row/feature counts. A
global rollup manifest should list all country partition manifests and aggregate
counts, rather than storing one opaque global file as the only recovery unit.

### Supersession

Never overwrite an immutable version. If a script, source, cleaning rule,
schema, or manual decision changes, create a new `dataset_version_id` and mark
the old manifest as superseded by the new one. The old durable files may be
retained or archived later, but the manifest must remain sufficient to
explain what changed.

### Near-Term Requirement

Before the next serious data run is used for Convex task generation, RA review,
analysis, or public products, add manifest validation around the run. The first
implementation can be small: compute file SHA-256 values, row/feature counts,
the generating Git commit, and a manifest hash for the NZ OSM annual extraction.
The same convention should then be applied to global country partitions.

## Implementation Milestones

### Milestone 1: NZ Hash Manifest

Before the 2026-05-07 NZ OSM annual extraction is used for any task generation,
create a tracked manifest that validates against
`schemas/data-manifest.schema.json`. The manifest should record the candidate
CSV, candidate GeoJSON, generated manifest, and any retained raw snapshot files.
It should include byte counts, SHA-256 hashes, row or feature counts, the
generating Git commit, command, and validation notes.

### Milestone 2: Manifest Validation Command

Add a repository command that validates data manifests against
`schemas/data-manifest.schema.json`. The command should be usable locally and in
continuous integration once CI is configured. The current templates have valid
JSON syntax, but schema validation is not yet automated in the repository.

### Milestone 3: Pipeline Integration

Update extract, normalise, clean, deduplicate, review-queue, and export scripts
so each stage emits or updates a manifest. A stage may consume a local
execution cache restored from a durable source, but it must record input
manifest IDs and output hashes. This makes the global pipeline replayable by
country and stage.

### Milestone 4: Global Rollup Manifests

Once country manifests exist, add a global rollup manifest per snapshot date.
The rollup should contain aggregate counts and references to country partition
manifests, not a single unpartitioned global artefact as the only recovery
handle.

### Milestone 5: Accepted Diff Manifests

Validated, accepted diffs are primary research data because gains, losses,
target-year states, density changes, and appeared/disappeared map layers must be
derived from them. Add an accepted-diff manifest before any diff is used for
research estimates.

An accepted-diff manifest must record:

- accepted event IDs;
- payload hashes and source-manifest links for every accepted event;
- target years covered;
- country, area, or grid partitions covered;
- the command, Git commit, schema versions, and taxonomy versions used;
- output hashes for reviewer JSON, summary CSVs, and any map/export artefacts;
- loss/gain/status-change summaries derived from accepted event replay.

Snapshot comparisons, including OSM annual comparisons, may produce lists of
places to check. They are not accepted loss/gain data until represented as
reviewed change events and included in an accepted-diff manifest.

## NZ OSM Annual Extraction

Historical follow-up: the local-only status and promotion checklist below describe the original extraction checkpoint. The inventory earlier on this page records later archive manifests. Use the dataset's current manifest to establish recoverability and downstream eligibility before repeating a promotion or assigning review work.

The 2026-05-07 strict New Zealand annual OSM extraction currently exists only
as ignored local execution-cache output under
`data/intermediate/nz_osm_temporal/`. This is not a project storage location.
The run is documented in
`docs/development/nz-osm-temporal-cleaning.md`, but the generated files still
need promotion to a named non-local project location before they are used as an
input to RA task generation or analysis.

Required promotion before use:

1. copy the CSV/GeoJSON list of places that appear in one OSM year but not
   another, the CSV/GeoJSON list of places with OSM opening or closure date
   tags, the run manifest, and any raw snapshot files needed for reproducibility
   to the project working store or durable archive;
2. compute SHA-256 checksums after upload/export;
3. add a tracked manifest recording object/file IDs, counts, checksums, source,
   script, parameters, and Git commit;
4. mark the dataset as `intermediate_lead`, meaning a generated list of places
   to check, not accepted evidence;
5. only then select a smaller RA task set or import the places to check into
   Convex.

## Operational Workflow

For each data-producing run:

1. Run the script into ignored temporary working files.
2. Inspect counts, warnings, and a sample of rows.
3. If the output is not useful, delete or leave it as disposable cache.
4. If the output may be reused, upload or copy it to durable project-controlled
   storage.
5. Generate checksums and counts from the durable copy or exported file.
6. Commit a manifest and, where useful, a journal note.
7. Downstream scripts consume either the durable copy or temporary working files
   restored from the durable copy, never an undocumented local-only file.

## Current Defaults

- RA-facing working files: project-controlled Google Drive.
- Live task coordination: Convex.
- Local execution cache: ignored `data/` and `exports/`, disposable and never
  the storage location.
- Source and research archive: the configured private project Google Cloud Storage archive, with dataset-specific manifests and authorised Git/LFS exceptions.
- Frozen export files: Convex file storage under the maintained frozen-export contract; the wider storage changes proposed in the lean-storage brief are not in effect.
- Public map/data products: generated only from reviewed exports and tracked
  committed app data.

No current default uses a maintainer laptop, repository checkout, or ignored
local folder as the storage location for reusable data.

This document deliberately does not add another storage provider. The immediate
problem is recoverability and provenance, not provider proliferation.
