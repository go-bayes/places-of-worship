# Layer families: area domains, collections, and submaps — design

Status: design note of 2026-08-29. The adopted decisions are stated below, and the remaining decisions are listed as open. Each step in the build sequence is specified in its own brief.

## Context

The global map is to carry several layer kinds: PoW points (default); country and subnational religion data (exists); economic, political, demographic and social variables on the same area units (vocabulary deliberately loose); and specialist within-country "submaps" of PoW and religious history (the NZ Anglican parish series compiled by Derbyshire (2013); Robert Woodberry's Vanuatu mission data). Data is built in the private research tier and shipped as static products; Convex is the task/evidence layer; Cloudflare = R2 tiles + workers. Question: what is general, what is specialist, and what to fix now so later layers are config, not runtime rewrites.

Woodberry's Vanuatu mission data comprise four xlsx workbooks: Protestant station locations from atlases; Catholic mission stations (January 2026); Catholic missionaries; Protestant missionaries. They hold georeferenced stations (dated) and person-level missionary records (dated postings), not polygons.

## The substrate (what exists)

- **One runtime, config per page.** `apps/regions/_shared/region-map.js`
  (~5.5k lines) serves the global map and ~102 country pages; each page is a
  `REGION_CONFIG`. That config *is* the per-country layer manifest;
  `apps/shared/data/region-catalog.json` is the generated cross-country one.
- **Area-domain registry, dormant.** `normaliseOverlayDomains` (~L2992),
  `setOverlayDomain` (~L5050); domain select renders when ≥2 domains. Design
  in `docs/development/multi-domain-overlay-design.md`; phase 1
  shipped 2026-07-17 (`overlay-registry-phase1-2026-07-17.md`); no page
  declares `overlays:`; `metricsFromProduct` was deferred and never built.
- **Products carry vocabulary the runtime ignores.** `area-summary.v2`
  requires `indicators[]`/`visual_layers[]`; runtime uses hardcoded
  `CENSUS_METRICS_BASE` (~L3090). And v2 rows are closed
  (`additionalProperties: false`, religion columns required, L221-252) —
  only `*_percent` columns can be added. A non-religion product cannot
  validate against v2.
- **Global vocabularies that do exist and must stay:**
  `schemas/denomination-taxonomy.json` (`taxonomy_code` hook in composition
  and in Pulotu) and `religionColors`. So: no global *indicator* vocabulary;
  the denomination taxonomy is the one optional cross-layer join key.
- **Non-census layer precedents.** Pulotu cultures
  (`pulotu-cultures-layer.md`): a separate *data source* (`#censusSource`)
  that swaps the whole temporal frame to three ordinal stages, hides the
  census fill and level select, own credit, never merged — but hardcoded
  (`pulotuState`, `RC.pulotuCultures`, L4172-4545). Dated places
  (`temporal-place-layer.md`): keyed to the *census* year, destined to be
  replaced by the `pow` per-year site-state export — it is tier 2 of the
  PoW family, not a collection.
- **Anglican prototype** (in the private research tier): standalone Access-gated page, contract `pow.unit-time-series.v1`. The design keeps it standalone and shapes the contract so that an engine mode can adopt it once the series may be published and *a second dataset proves the abstraction*. Its grammar (diocese colour, sqrt size, unplaced tray, sparklines) is not in the engine.
- **Portal temporal redesign** (branch `design/portal-temporal-redesign`,
  unmerged): `site_lifespan_v1` segments with start/end mode + basis;
  derived census-year states; bulk lane `vu-woodbury-historical-sites-001`;
  PR-B0 (`WIDE_EVIDENCE_FIELDS` shared constant) blocking; decisions
  D1–D12 open. `convex/batchImport.ts` today: `first_date`/`last_date`
  only, `IMPORT_MAX_ROWS = 200`, rows require name/country/locator.
- **Shareable state lives in the hash** (`#map=`, `#f=`, `#d=metric:year`,
  L2603-2620, L3222-3235); query params are tile overrides only. Under
  Pulotu `d=` is dropped and nothing carries source/stage — a Pulotu view is
  not shareable today.
- **Governance:** product = private-tier build script + `manifests/*.json`
  + licence line; measurement-diversity principle (kinds displayed side by
  side, never blended); a licence position recorded for every source.

## The unit of analysis (governing)

The place of worship is the unit of analysis, and this governs everything
below. A PoW unit is mappable in time and attaches to a community. It has
properties in space and time: a location (approximate where it cannot be
pinned, with the basis declared), a denomination, perhaps a congregation
size, and whatever else we learn to record. Nearly every measure in
Derbyshire's thesis and in the Anglican Church's published series — acts of
communion, offerings, average attendance — is an attribute of such a unit at
a time, with place typically, though not necessarily always, fixed. Measures
we publish on areas are **derived from these units**: the share of places of
worship in a region at a given time is a statistic computed over units, not
an independent quantity.

Three consequences follow, and they revise the family scheme drafted earlier
in this document.

**1. The attribute set is a square structure with extensible columns.**
Unit × time × attribute. The research tier already carries this shape:
`site`, `site_snapshot`, `indicator`, and `indicator_observation` — the last
attaching a value to a site, a snapshot, an area unit, a country, or a grid
cell for a period.
Learning something new about places of worship therefore adds a **declared
indicator**, never a schema change. The schema is fixed; the vocabulary
grows. This is the same principle already adopted for area domains, applied one
level down.

**2. A source of PoW units is not a separate ontology.** The Anglican parish
series and Woodberry's mission stations describe places of worship. Their
units are sites, and their metrics are indicator observations on those sites.
They belong to the places-of-worship family and feed the master; the
`collection.v1` product is a governed *view* of those observations carrying
its own provenance, licence, credit, and time model — not a parallel kind of
thing. Only a collection whose units are genuinely not places of worship
(Pulotu cultures, which are cultures) stands outside the family, and the
never-merge rule is what keeps it outside. `unit_kind` in the contract must
therefore declare whether a collection's units are sites, and a collection of
sites must be able to carry `pow_site_ref`.

**3. Area domains divide by derivation, and must say which they are.**
Place counts, places per 10,000 residents, density, and denominational shares
of places of worship are **derived** from the unit table, and inherit its
coverage limits exactly. Census religion, language, and economic indicators
are **independently enumerated** and inherit the enumeration's limits
instead. Both render as choropleths; a product must declare which it is, so
that a reader is never invited to read a coverage artefact as a finding.

**The invariant: always locatable on a map in time.** Every PoW unit carries
a location — exact, or approximate with its basis and precision declared —
and a time extent. It follows that an unplaced unit is a work queue item, not
a display state: the Anglican prototype's 344 unplaced parishes are a
matching queue that should feed the portal's task list, not a permanent tray
beside the map. Where a unit's location changes, the location is an attribute
of the unit at a time like any other, which is what the fixed-place
qualification above reserves.

## Architecture: the families as revised by the unit of analysis above

### Family 0 — PoW (the default, always)

Tiles (`pow-places`, `pow-overview`) + dated places + the whole Convex →
`pow` → master lane. Unchanged. Dated places stays here (census-year keyed).

### Family 1 — Area domains (choropleths on area units)

Religion, language, population, economy, politics … share: a
`boundary_set_id` + one product per domain × level + an indicator registry
*inside the product*.

- **Vocabulary is per product.** Each product declares `indicators[]` (id,
  label, unit, denominator, method, quality notes, `kind` seq|div|cat,
  `decimals`, `codes` for categorical). The runtime reads them. This is the
  answer to "no global vocabulary": the only global fields are `domain`,
  `unit`, `kind`, and the area key `boundary_set_id:area_code`.
  Cross-country aggregation is refused by default (the minority-share trap
  already shows why).
- **Schema:** `area-summary.v3` (or sibling `area-indicators.v1`): rows
  require identity + `year` + `source_dataset_ids` + `quality_flag`; every
  value column must be declared in `indicators[]`; `domain` required. v2
  stays for religion untouched (adopted; see Adopted decisions).
- **Same units by construction:** a domain product must reference an
  existing `boundary_set_id`; builder fails on frame mismatch (vintage rule
  already enforced).
- **Runtime:** `metricsFromProduct` in `buildCensusMetrics` (L3183) reading
  `summary.indicators` in `loadCensusData` (L3544-3580), `format` from
  `unit`, hardcoded table as fallback; per-domain popup table (design §7).
- **Pilot:** VU language domain from census tables tabulated by Guy Lavender Forsyth (the phase-2 pilot of the overlay design). Geography (adm1 / area council / island) is open, and reuse terms for the island tables have not been confirmed by VBoS.

### Family 2 — Collections (dated units with their own time model)

Pulotu cultures, Anglican parishes, Woodberry stations/missionaries, future
archaeology. Share: units with nullable location, dated presence, optional
metric series, optional tenures (people attached to units), per-unit
provenance, collection passport (credit, licence, construct, time model).

- **Contract `schemas/collection.v1.schema.json`:** GeoJSON
  FeatureCollection + required `meta` {`collection_id`, `label`,
  `country_codes`, `unit_kind`, `construct` (one-line regime statement),
  `credit`, `source_datasets[]` (reuse v2 `SourceDataset`),
  `temporal_model: {kind: interval|series|stages, axis:
  calendar_year|ordinal, stops[], per_metric_stops?}`, `metrics[]` (id,
  label, unit, kind seq|div|cat, `codes`, colours outside census
  palettes)}. Feature properties: `unit_id`, `unit_kind`, `name`,
  `start_year`/`end_year` + `start_basis`/`end_basis` (lifespan
  vocabulary), `series{}`, `tenures[]` (`person_ref`, years; names only as
  the personal-details rules below allow), `location_basis`/`location_confidence`/`representative_area`,
  `sources[]`, optional `taxonomy_code`, optional `pow_site_ref`.
  `pow.unit-time-series.v1` becomes a strict profile so `anglican.html`
  migrates by rename.
- **One contract, two renderers.** The engine renders `interval` (calendar
  slider, dated-places predicate against the collection's own stops) and
  `stages` (Pulotu time strip). `series` with the Anglican grammar stays
  standalone (see Adopted decisions).
- **Each collection is its own data source** (the Pulotu design generalised):
  selecting it swaps the timeline to its own stops; PoW dots remain
  optional; never merged with census or with each other; own regime line
  and credit in the passport (replace hardcoded Pulotu credit L4684-4692).
- **Identity link:** `pow_site_ref` on a unit; when a station becomes an
  accepted PoW site the runtime dedupes (hide / badge / both — open decision).
- **People are attributes of units.** Missionaries → `tenures[]` on
  stations (mirrors Anglican clergy tenures). Names on screen follow the
  personal-details rules below.
- **Pilot:** Woodberry Vanuatu missions — the "second dataset" the Anglican
  synthesis required before generalising.

### What a "submap" is

Not a new surface for engine-renderable collections: a country page whose
`REGION_CONFIG` declares `collections{}`/`overlays{}` plus a **preset** (a
named hash state with title and credit card), e.g.
`/regions/vu/#p=woodberry-missions`, listed on the country overview page
and in the region catalog. Grammar-specific data
(Anglican) stays a standalone page reading the same contract.

### What is general to every map

1. **PoW input/review** — one pipeline. Collections that assert PoW facts
   (mission stations are almost always worship sites) enter it via the
   bulk lane (`site_lifespan_v1` after PR-B; today `batchImport.ts`), with
   credit to the source, and the collection stays a display layer. Rule:
   **Convex holds claims about places of worship; everything else is a
   governed product.** The collection builder emits the bulk-import CSV
   from day one so the PoW lane is ready when it opens (avoids double entry).
2. **Credit and licence** — `meta.credit` + data-manifest.v2 per product,
   rendered in passport and popup.
3. **Time** — one visible time control, rebuilt from the active source's
   own model.
4. **URL hash state** — `s=<collection>` `t=<stop>` `m=<metric>`
   `dom=<domain>` `p=<preset>` beside `d=metric:year`; handoff carries them
   (`handoffCarrySegment` L5271).
5. **Manifest** — extend `REGION_CONFIG` (`overlays`, `collections`,
   `presets`; retire `pulotuCultures` into `collections.pulotu` behind a
   shim); `build_region_catalog.py` aggregates. No third file.

## Build sequence (each a PR; no behaviour change for non-opted-in pages)

Pilot 1 — Woodberry collection (proves Family 2):
1. Private research tier: quarantine the four xlsx with `sources.csv` (SHA-256, permission text) and profile them (date columns, georeference source, atlas licences, station↔missionary join).
2. places-of-worship: `schemas/collection.v1.schema.json`; fixtures from
   the Anglican feed and Woodberry's data; `schemas/README.md`.
3. Private research tier: `build_vu_woodberry_missions.R` (model:
   `build_pulotu_cultures.R`) → `apps/regions/vu/data/collections/
   woodberry_missions.geojson` + `manifests/vu-woodberry-missions-*.json`
   + bulk-import CSV.
4. region-map.js: generalise `pulotuState`/`PULOTU_*` (L4172-4545) into
   `collectionState` + `RC.collections`; source select from config;
   timeline branches on `temporal_model.kind`; legend/passport from
   `meta`; interval filter reuses the dated-places predicate (L4127-4135).
   Gate: Pulotu byte-identical/screenshot-identical on all nine opt-in
   pages.
5. `apps/regions/vu/index.html`: `collections: {pulotu, woodberry_missions}`
   + preset; overview page credit.
6. Hash state `s/t/m/p`; addendum to `multi-domain-overlay-design.md`.
7. After PR-B0/PR-B and D1–D12: stations into the bulk lane with Woodberry as
   research assistant and reviewer; `pow_site_ref` back-filled; dedupe rule live.

Pilot 2 — VU language domain (proves Family 1 beyond religion):
8. `area-summary.v3` schema.
9. Private research tier: `build_vu_language_area_summary.R` →
   `area_summary_<level>_language.json` + manifest crediting Guy Lavender Forsyth.
10. Runtime `metricsFromProduct` + per-domain popup; gate: NZ/BR/VU
    byte-identical for religion.
11. VU `overlays: {religion: legacy, language: {...}}`; domain select
    appears.

Then: Anglican feed → collection.v1 (rename, standalone stays);
socio-economic domains per country as source assessments deliver products.

## Personal details

**We do not publish personal details without permission, even where those
details are already in the public domain.** Public availability is not consent,
and it is not a licence. This governs every surface the project publishes —
maps, collections, exports, downloads, and figures — and it binds regardless of
how a record reached us or how freely it circulates elsewhere.

Two datasets in this design show why. The Derbyshire parish series carries 1,844 named clergy, of whom 583 have activity in 2000 or later and 258 hold tenures still open at the thesis's 2012 horizon. Woodberry's missionary workbooks carry about 110 persons who may be living, several with ni-Vanuatu names and a `From Vanuatu` flag, and so likely resident and locally known. A dataset's historical framing establishes nothing about whether its persons are alive; **only a recorded death date is positive evidence of decease.**

The current rule is in the [confidence standard](../confidence-standard.md), section "Published names": a person is treated as living unless a death date is recorded from a cited source, and a living person appears on a published surface only under a pseudonym. The requirements this note first set out follow; where they differ from the confidence standard, the confidence standard governs.

- A name reaches a public surface only where a death is recorded, or where the
  person has given permission. Otherwise initials, a role, or a count.
- `person_names_public` in `collection.v1` governs **publication, not
  retention**. Names stay in private, access-controlled feeds for audit; the
  consuming page drops them at load, so no render path can reach one. Stripping
  a private audit trail protects nobody, since the protection comes from not
  rendering.
- The same test applies to any personal detail, not only names: addresses,
  photographs, roles held at datable times, and anything that identifies a
  living person.
- Where a source's own terms and this rule disagree, this rule governs.

## Adopted decisions

- Woodberry collection pilot first; VU language domain second; socio-
  economic domains after both.
- Missionaries render as tenures on stations, each with its source in the station popup's tenure disclosure, and Woodberry reviews the material before it ships. Names follow the personal-details rules above. In the Catholic missionaries workbook, 15 of 198 persons have a birth year within 95 years and no recorded death (born 1937–1954), on a file with 94.9% birth-year and 85.9% death-year coverage, so these 15 are a specific checkable list. In the Protestant missionaries workbook, 95 of 686 have no recorded death and a last record in 2015 or later, on a file with no birth years and 28.3% death coverage, so absence of a death record carries almost no information. The Southern Cross Log sheet is wholly historical (nothing after 1972). The Derbyshire incumbents feed carries 3,637 tenure rows over the 1,844 named clergy, 230 of whom have activity in 2010 or later, so the Anglican no-names-in-DOM rule applies there as well.
- Stations: a display collection, with the stations also seeded as tasks in the Vanuatu task list (the `adminUpsertTasksFromStaticMap` route used for the Port Vila 2010 survey batch), with Street View links where Vanuatu coverage allows; bulk lifespan import follows PR-B0/PR-B. The collection builder emits the task-seed and bulk-import CSVs from day one.
- Non-religion area domains use `area-summary.v3`; religion stays on v2.
- Submap = preset hash state on the country page (no dedicated pages for
  engine-renderable collections).
- Anglican: **permanent standalone**, kept live as an access-controlled page. The submap credits Noel Derbyshire's thesis (Derbyshire, 2013) and Peter Lineham. The thesis permits research and private study only, so the parish series stays in the private research tier until its publication is permitted.
- Contributor portal declutter (supersedes the PR-A order in `docs/portal-temporal-redesign-plan.md` §1 where they conflict): sign-in only on entry → chooser (Assigned tasks | Add places) → separate portal modes; the add-place map offers address search, lat/long entry, and pin drop, with satellite imagery (MapTiler, paid plan) so contributors can guide pins onto structures.

## Open decisions

1. Woodberry temporal treatment: calendar interval on own stops
   (recommended) vs Pulotu-style stages; Woodberry's credit line wording;
   licence of the atlases he georeferenced.
2. Who assigns `founding_stated` vs `first_seen_only` basis for stations;
   dedupe behaviour when a unit gains `pow_site_ref` (hide / badge / both).
3. Public label of the source control ("Data source" vs "Collection").
4. VU language geography; reuse terms for the island tables, which VBoS has
   not confirmed.

## Verification

- Products validate against their schema (`scripts/validate_area_summaries.sh`
  extended to `collection.v1`); manifests validate.
- Byte-identical religion products and screenshot-identical NZ/BR/VU and
  the nine Pulotu pages before/after each runtime step.
- VU page: Woodberry source selectable, own timeline, credit visible,
  census artefacts untouched; preset hash opens the state; handoff to the
  global map carries it.
