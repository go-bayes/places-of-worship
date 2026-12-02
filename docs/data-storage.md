# Data Storage and Tracking

This document inventories where data lives today.

The operational storage pipeline is defined in
`docs/data-storage-pipeline.md`. That document is authoritative for the rule
that ignored local data is cache only and must be promoted to durable
project-controlled storage before it is used for analysis, review, or task
generation.

## Current Data Locations

### External Services (not stored in this repo)
- Basemap tiles and styles: MapTiler Cloud (subscription), consumed by
  MapLibre in the browser.
- Street View: Google Maps JS API (key in `apps/global/config.public.js`).
- Custom tiles hosting: a Cloudflare Worker (`tools/tiles-r2/`) serving
  `z/x/y` vector tiles from PMTiles archives in a Cloudflare R2 bucket at
  `tiles.placemap.org` (cutover 2026-07-22; the earlier Martin-on-GCP VM
  was deleted at the same time). The hostname is a Worker custom domain on
  the separate `placemap.org` zone, matching `tools/tiles-r2/worker/wrangler.jsonc`
  and the tile URLs in `apps/regions/_shared/region-map.js`.
  - Tilesets: `places`, `places-overview`, `buildings`, `nz-polygons` (neither the public maps nor the RA and review portals read `places` or `places-overview` any longer).
  - Versioned tilesets (tiles v2, build 20260722; manifest
    `tools/tiles-r2/manifests/tiles-v2-20260722-0ce3c532af1e.manifest.json`,
    with its validation report beside it, on `main` at commit
    `8dae8c76`; the unversioned `tiles-v2-20260722.manifest.json` there is the
    superseded earlier build):
    `places-overview-v2-20260722` (a thinned sample of every place, z0 to 5,
    read by the public maps) and 210 `ra-dots-<cc>-20260722` archives (every
    place of one country, z3 to 7, read by the RA and review portals below
    zoom 8) and `places-v2-20260722` (the public places tier: z8 to 18
    byte-identical to `places`, z6 and z7 a fraction-preserving sample with at
    most 500 KB a tile; manifest `tools/tiles-r2/manifests/places-v2-20260722.manifest.json`).
    The public maps read `places-v2-20260722` for the places layer from zoom 6
    (the counts panel says "Places shown" below zoom 8 and until every drawn
    places tile is z8 or higher, "Total" after);
    the RA layers keep the unversioned `places`, from zoom 8 only. The
    archives are served by the Worker that routes versioned names.
  - Grid-thinned tiers (build 2026-10-13; manifests
    `tools/tiles-r2/manifests/places-overview-v2-20260722-grid.manifest.json`
    and `places-v2-20260722-grid.manifest.json`, validation reports beside
    them): `places-overview-v2-20260722-grid` (z0 to 5) and
    `places-v2-20260722-grid` (z6 and 7 thinned, z8 to 18 byte-identical to
    `places`). Each zoom keeps one dot per screen-pixel cell, religion and
    denomination, with `n` the number of places the dot stands for, so
    thinning happens only where dots overlap and a sparse country keeps
    every place; the fraction samples of 2026-10-07 drew about 2 percent of
    the places everywhere. The public maps read these two archives
    (`apps/regions/_shared/region-map.js`) until the 2026-09-01 edition
    below replaced them; the superseded fraction-sampled archives stay in R2
    under their immutable names.
  - OpenStreetMap edition of 2026-09-01 (build tools and procedure in
    `tools/tiles-r2/README.md`, section "OpenStreetMap edition build";
    manifests `places-overview-v2-20260901-grid.manifest.json`,
    `places-v2-20260901-grid.manifest.json`,
    `places-v2-20260901-possible.manifest.json` and
    `ra-dots-20260901.manifest.json` in `tools/tiles-r2/manifests/`, with
    `validation-report-osm-edition-20260901.json` beside them). Every
    archive holds only objects tagged `amenity=place_of_worship`, in every
    country (1,618,270 places), and every record carries its OSM key:
    `places-overview-v2-20260901-grid` (z0 to 5), `places-v2-20260901-grid`
    (z6 and 7 thinned, every place from z8) and 248 `ra-dots-<cc>-20260901`
    archives (z3 to 7, one per country code, `zz` included). Worship-type
    buildings without the tag form the separate
    `places-v2-20260901-possible` archive (layer `places_possible`, z8 to
    18, 133,446 records), which no count includes. The client switch points
    the public maps (`apps/regions/_shared/region-map.js`, which requests the
    possible archive only once a visitor turns on the key's "Possible or
    former places" switch) and the RA
    and review portals (`apps/regions/nz/js/unvalidated-places.js`, which
    never request it) at these names. The July archives stay in R2 under
    their immutable names.
  - Local copies of the archives are kept outside the repo; the worker
    README records the upload and rebuild procedure.
- Site domain: `religionmap.org` is served by GitHub Pages (`CNAME` at the repo root) with DNS on Cloudflare. The redirect domains (`placesmap.org`, `powmap.org`) and the tiles host are Worker custom domains on separate zones.
  - Keep the apex A/AAAA records and the `www` CNAME **DNS only** (grey cloud) for the GitHub Pages setup. Proxying these records interrupted GitHub Pages certificate renewal (`https_certificate.state = bad_authz`). An expired origin certificate can produce Cloudflare error 526 when strict origin-certificate validation is enabled. To recover, set the records to DNS only, remove and re-add the custom domain under Settings → Pages to restart issuance, wait until GitHub Pages reports `approved`, then enable Enforce HTTPS. Inspect the certificate with `gh api repos/go-bayes/places-of-worship/pages --jq .https_certificate`.
  - **GitHub Pages certificate repair, 2026-09-18.** GitHub Pages reported an approved replacement certificate valid until 2026-12-17. HTTPS enforcement was enabled, and the HTTPS apex returned 200.
  - Cloudflare Pages serves the same repository at `places-of-worship.pages.dev` and its preview subdomains. The cutover of `religionmap.org` to Cloudflare Pages is planned. See the [hosting guide](development/cloudflare-pages-hosting.md).

### Repository (tracked)
- Regional app data (served directly by GitHub Pages in production):
  - `apps/regions/nz/data/*.json`, `apps/regions/nz/data/*.geojson`
- Global datasets and extracts:
  - `data/global/*_places.json`
  - `data/global/*.parquet`
- Raw extracts (provenance snapshots):
  - `data/raw/osm/*`

### Repository (documentation + schemas)
- Schemas: `schemas/*.schema.json`
- Pipeline docs: `docs/*.md`
- Script entry points: `scripts/*`

## How Data Flows Today

1) Raw data downloads land in `data/raw/`.
2) Processing scripts read from `data/raw/` and `data/global/`.
3) Regional app data is emitted to `apps/regions/<iso2>/data/`.
4) Custom tiles are generated locally as PMTiles archives, uploaded to Cloudflare R2, and served by the tile Worker.
5) In production, the frontend fetches regional JSON and GeoJSON from GitHub Pages and custom tiles from the tile Worker.

## Gaps / Uncertainties to Confirm
- Archive rebuild and upload automation beyond the procedure in `tools/tiles-r2/README.md`.
- Whether any global data should move off-repo to object storage.

## Planning Source of Truth

Data tracking and diff strategy decisions live in the project's private planning records. The active storage workflow lives in `docs/data-storage-pipeline.md`. This document is an inventory reference.

Related templates:
- `docs/data-manifest-template.snapshot.json`
- `docs/data-manifest-template.diff.json`
