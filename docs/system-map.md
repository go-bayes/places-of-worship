# System Map

This document maps how data moves through the Places of Worship project, which layer owns each stage, and where authority boundaries sit. Every piece of work belongs to one primary stage and respects the boundaries between provisional intake, human review, frozen release bundles, and master reconstruction.

## Ordered Data Lifecycle

All incoming claims—whether a single-place nomination from the map or a structured batch extracted from a documentary source—follow one ordered seven-stage lifecycle:

```mermaid
flowchart LR
  classDef planned stroke-dasharray:5 5
  subgraph IN["1. Input"]
    N["Single-place nomination / correction<br/>map panel or contributor portal"]
    B["Batch / documentary source intake<br/>spreadsheets, directories, historical lists"]
  end
  B --> X["Extract & normalise<br/>schema validation, source provenance,<br/>licence check, local staging"]
  X --> C
  N --> C["2. Check & Stage<br/>automated C1–C9 checks, duplicate screen,<br/>privacy & sensitivity routing, content hash"]
  C --> R["3. Review<br/>independent reviewer decision,<br/>name confirmation, return for revision,<br/>batch review & sampling"]
  R -- returned --> N
  R --> F["4. Accept & Freeze<br/>project-lead release & sign-off,<br/>place identifier minting, frozen bundle"]
  F --> S["5. Store & Reconstruct<br/>immutable archive bundle, pow export verify,<br/>accepted-event log & deterministic replay"]:::planned
  S --> P["6. Publish<br/>versioned PMTiles, global & country maps,<br/>documented research downloads"]:::planned
  P --> V["7. Revise<br/>corrections, reopen with evidence,<br/>append-only supersession"]
  V --> C
```

Dashed stages mark the remaining downstream build steps: today both live pipelines run cleanly through **Stage 4 (Accept & Freeze)** and `pow export verify`, while automated master replay (`pow accept`, `pow rebuild-master`) and tile composition from accepted snapshots are next in sequence. Public map tiles currently serve the 1 September 2026 OpenStreetMap edition plus country census-religion overlays.

## Stage-by-Stage Contract

| Stage | Primary owner | Store / artefact | Input -> Output | Authority boundary |
|---|---|---|---|---|
| **1. Input (single place)** | Signed-in contributor (`ra`, `reviewer`, `pi`) | Convex `place_changes` (or legacy portal `tasks` / `evidence_drafts`) | Place key or pin + proposed values + source evidence -> `open` change record + `opened` event | `Nominate missing PoW` creates a provisional candidate; nothing writes directly to the master or public map. |
| **1. Input (batch / source)** | Maintainer / research pipeline | Source archive + manifest + local staging (`pow validate` / `pow stage`) | Documentary or dataset extract -> normalised rows carrying a shared source claim and licence record | Source licence and provenance are recorded before import; restricted sources stay out of public repositories. |
| **2. Check & Stage** | Backend checks (`convex/lib/placeChangeChecks.ts`) and `pow validate` | `place_changes` checklist, lane (1–3), `content_hash` | Open change -> checked change with C1–C9 outcomes, duplicate flags (C4), and privacy/sensitivity screens (C8–C9) | Sensitive or restricted claims (lane 3) route exclusively to the project lead and never batch-release. |
| **3. Review** | Named reviewer (never the author of the change); optional advisory readings | Embedded `decision` + append-only `place_change_events` (or `batch_review_entries`) | Checked change -> `accepted`, `declined`, or returned for revision | Reviewer organisation access and role checks enforced on the backend; authors cannot accept their own changes. |
| **4. Accept & Freeze** | Project lead (`pi`) | `place_change_bundles` (or legacy frozen `exports.ts` bundles) | Accepted changes (single, sampled batch, or signed-off source) -> `released` changes, minted place identifiers, immutable bundle + `manifest_hash` | Project-lead release only; frozen bundle bytes are content-addressed and never overwritten. |
| **5. Store & Reconstruct** | `pow` Rust CLI (`crates/pow-cli/`) + durable object storage | Immutable bundle archive (R2 + mirrored durable store), accepted-event log, reconstructed snapshots | Frozen bundle -> `pow export verify` -> accepted event replay -> deterministic master site states by target year | Only `pow` constructs canonical master state; Convex holds live workflow state, never the master database. |
| **6. Publish** | Tile & release builders (`tools/tiles-r2/`, `scripts/`) | Versioned PMTiles on R2 (`tiles.placemap.org`), static map pages (GitHub Pages at `religionmap.org`, Cloudflare Pages previews), documented downloads | Master snapshot + OSM baseline + country census summaries -> published map tiles and research tables | Licence compatibility, sensitivity clearance, and explicit project-lead release precede publication. |
| **7. Revise** | Contributor proposes; reviewer decides; project lead releases | Append-only `place_changes` (`corrects`, `revises`) and superseding bundles | Released place -> correction, evidence-backed reopen, or problem report -> new change entering Stage 2 | History is append-only; prior frozen bundles and decisions remain intact for audit. |

## Current Transition: One Unified Path

The codebase currently carries two workflow layers during transition:

1. **Unified global change layer (`convex/placeChanges.ts`, `convex/batchReview.ts`, `apps/global/panel/`):** One five-state change record (`open`, `accepted`, `released`, `declined`, `withdrawn`), inline C1–C9 checks, lane routing, append-only events, batch review with sampling and hash-chained history, and frozen release bundles. This is the target path for single-place and batch contributions.
2. **Legacy task-map and occupancy portals (`convex/tasks.ts`, `evidence.ts`, `occupancies.ts`, `reviews.ts`, `acceptances.ts`, `exports.ts`, `apps/regions/nz/{verification,review}.html`):** Serves the existing New Zealand and multi-country verification portals and frozen `pow-export-bundle.v2` exports. Once multi-use occupancy facets are carried on the unified layer and accepted legacy bundles are bridged into `pow`, legacy intake will freeze and retire in a coordinated backend migration.

## Module Boundaries

| Module | Owns | Does not own | Main interface |
|---|---|---|---|
| **Source Library & Manifests** | Durable source copies, SHA-256 manifests, licence and access notes. | Accepted site states or cleaning overrides. | Manifested source packages in project-controlled storage. |
| **Shared Workflow Layer (`convex/`)** | Authentication, role checks, provisional nominations, review queues, batch review, and frozen export bundles. | Canonical master reconstruction or public map tile builds. | Authenticated Convex queries and mutations (`placeChanges`, `batchReview`, legacy portal modules). |
| **Governed Revision Tooling (`crates/pow-cli/`)** | Schema validation, SQLite staging, event proposals, diff reports, content-addressed hashing, and export bundle verification. | Live user sessions or browser UI. | `pow validate`, `stage`, `propose`, `diff`, `object`, `export verify`. |
| **Tile & Context Pipeline (`tools/tiles-r2/`, `scripts/`)** | Versioned PMTiles generation and R2 upload, country registries, census-religion area summaries, and CSP/runtime builds. | Provisional review state or unreviewed writes. | Versioned PMTiles archives and validated JSON/columnar country summaries. |
| **Public & Portal UI (`apps/global/`, `apps/regions/`, `apps/guides/`)** | World map, 102 country data maps, signed-in contribution/review panels, and public guides. | Direct writes to master data or public tiles. | Static HTML/CSS/JS served via GitHub Pages (with Cloudflare Pages previews). |
| **Governance & Checks (`schemas/`, `.github/workflows/`, `scripts/`)** | Data contracts, operational definition, confidence standard, CSP stamping, public-boundary checks, and regression suites. | Day-to-day content adjudication. | Automated CI checks and published standards under `docs/`. |

## Related Canonical Documents

- [Operational definition](operational-definition.md) — what counts as a place of worship at a specified time.
- [Confidence standard](confidence-standard.md) — how recorded evidence and judgements carry confidence.
- [Data storage pipeline](data-storage-pipeline.md) and [Data storage](data-storage.md) — durable storage, manifests, and R2/archive boundaries.
- [Batch review contract](development/batch-review.md) — preview batch review, sampling, and hash-chained entries.
- [Change record contract](development/change-record.md) — five-state change lifecycle and checks.
- [Frozen exports](development/frozen-exports.md) and [Evidence versions](development/evidence-versions.md) — immutable export and hashing contracts.
- [UI style guide](ui-style-guide.md) — interface wording, layout, and chrome conventions.
