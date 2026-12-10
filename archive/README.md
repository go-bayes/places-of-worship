# archive/

Two kinds of material share this directory. Check which kind a file is
before deleting it.

## Cited provenance (keep)

Source extracts and manifests that `docs/data-storage-pipeline.md` cites as
the archived origin of committed app data. They are part of the provenance
chain, not dead code.

- `statsnz-cen23-tbt-ta-religion/` — Stats NZ CEN23_TBT_008 extract
  (retrieved 2026-07-18) behind `apps/regions/nz/data/ta_aggregated_data.json`.
- `stats_nz_religious_affiliation_by_ta.csv` — the superseded Figure.NZ
  fallback the 2026-07-18 ruling replaced; retained because the pipeline doc
  cites it.
- `statsnz-2023-census-totals-sa2/` — SA2 religion extract and manifest
  (retrieved 2026-06-13).
- `statsnz-territorial-authority-2025-SHP/` — boundary metadata for the 2025
  territorial-authority layer.
- `geoboundaries-vut/`, `osm-vu-pow/` — Vanuatu boundary and OSM
  place-of-worship manifests behind the VU research map.

## Legacy (retired)

The pre-2026-02 prototype under `legacy/` (FastAPI stubs, original `frontend/` and `src/` apps, one-off extraction scripts, planning notes, and backup TA JSON experiments) was removed from the checkout on 2026-12-11 and remains in Git history. Only `legacy/ta-json/ta_aggregated_data_statsNZ.json` and `legacy/ta-json/ta_complete_census_data.json` remain until downstream NZ TA scripts are retargeted.
