# Scripts

Data preparation and pipeline utilities.

Outputs:
- `apps/regions/nz/data` for the NZ enhanced app.
- `data/` for global or intermediate datasets.

Run scripts from the repo root so relative paths resolve.

Canonical workflow:
- Use the R scripts below as the primary research pipeline.
- Keep Python for the API and supporting utilities where there is a clear advantage.

Python environment:
- Use `uv sync` for the lightweight default Python environment.
- Run standard-library support scripts with `uv run` when needed.
- Install archived legacy Python dependencies only when inspecting old code with
  `uv sync --extra legacy`.

Current NZ cleanup utilities:

- `build_ta_aggregated_from_cen23_tbt.R` (in the project's private records): validate the archived official Stats NZ CEN23_TBT_008 extract for 2013, 2018, and 2023, align it to the 67 shipped TA codes, and write `apps/regions/nz/data/ta_aggregated_data.json`. The former Figure.NZ fetcher now lives at `fetch_ta_religion_data.R` (in the project's private records) and its CSV is a superseded fallback.
- `build_nz_area_summary.R` (in the project's private records): build the territorial-authority `area_summary` product from current NZ places, TA boundaries, and official 2013/2018/2023 religion data.
- `clean_nz_places.py` (in the project's private records): remove obvious non-worship records from the committed NZ places datasets (moved to the private tier 2026-08-14, with `build_nz_review_queue.py`, `build_osm_dated_places_products.R`, `optimize_places_data.py`, and `update_counts.R`).
- `scripts/build_ra_working_sheet.py`: build the project-owned RA Google Sheets import workbook from `docs/templates/ra-historical-site-evidence/`; the generated `.xlsx` goes under gitignored `exports/` and should be imported into Google Drive as a native Sheet. The workbook includes frozen headers, filters, and dropdown validation for the main controlled fields.

Current global pipeline scaffolding:

- `scripts/build_vu_woodberry_import.py`: build the PR-D bulk occupancy import for Bob Woodberry's Vanuatu mission stations from the two station workbooks quarantined in the private research tier (`raw/vu_woodberry/` under its data directory, hash-checked): per workbook a bulk-import CSV (one row per period), chunked run files for `batchImport:adminImportOccupancyBatch`, and a build report naming every repair, exclusion, and reading rule; outputs go to `derived/vu_woodberry_import/` under the same directory. Run with `POW_PRIVATE_DATA_DIR=<private data directory> uv run --with openpyxl python scripts/build_vu_woodberry_import.py`, or pass `--input-dir` and `--output-dir`. Tests: `python3 -m unittest scripts/test_build_vu_woodberry_import.py`.
- `scripts/build_occupancy_dated_places.py`: merge one dated-places feature per reviewer-accepted occupancy (plus relocation transition lines) from materialised Convex exports into `apps/regions/<cc>/data/dated_places.geojson`; OSM date-tag features are kept. Tests: `python3 -m unittest scripts/test_build_occupancy_dated_places.py`.
- `scripts/extract_global_data.R`: raw global extractor that writes dated country payloads to `data/raw/osm/<snapshot_date>/`.
- `scripts/normalize_global_places.R`: normalise raw country payloads into a stable intermediate schema under `data/intermediate/global/<snapshot_date>/`.
- `scripts/clean_global_places.R`: apply conservative shared cleaning rules to normalised country datasets and write cleaned outputs and manifests under `data/intermediate/global/<snapshot_date>/`.
- `scripts/deduplicate_global_places.R`: collapse only very likely duplicate cleaned records and write deduplicated outputs and resolution logs under `data/intermediate/global/<snapshot_date>/`.
- `scripts/build_global_review_queue.R`: classify cleaned or deduplicated country datasets into review queues under `docs/review_queues/<snapshot_date>/`.
