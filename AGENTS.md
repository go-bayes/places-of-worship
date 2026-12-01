# AGENTS.md

Contribution rules for people and coding agents who change this repository. The repository is public: every tracked file, commit message, branch name and pull request is published, so this file carries only public, generic rules.

## Scope

- Direct requests from the maintainer take precedence over this file.
- Use New Zealand English.

## Where To Look

- `README.md`: what the project is and how the site is served.
- `ROADMAP.md`: high-level phases, non-goals, and long-horizon direction.
- `docs/system-map.md`: compact module map. Use it to place work inside the right part of the system.
- `LEXICON.md`: plain-language project terms for reports, RA-facing docs, README copy, diagrams and summaries.
- `docs/operational-definition.md`: stable public entry point for the current operational definition. Update this canonical page whenever the project adopts a revised definition, and preserve each adopted version as a dated snapshot under `docs/development/`. Link current instructions to the canonical page; link a dated snapshot only when a study or decision needs the historical rule. Keep every dated definition or discussion draft complete. Add supersession notices while retaining the original text.
- `docs/edge-cases.md`: register of real places that test the operational definition, the data model or the path to the public map. Add an entry whenever a case exposes a gap or a strain in those rules, using public facts only, and link the rule it leads to once one is adopted.
- `CHANGELOG.md`: durable progress. Update it for user-visible docs, schemas, scripts, data products, or deployment behaviour. Add dated entries under `## Unreleased`, using ISO dates such as `### 2026-05-03`. Record what changed, not how the work was organised.
- `docs/documentation-health-check.md`: periodic staleness checklist for README, roadmap, FAQ, RA docs, storage docs, and Convex docs.
- `docs/api/convex-functions.md`: inventory of Convex queries and mutations, their roles, and their workflow position.
- `docs/api/workflow-scripts.md`: catalogue of workflow-facing scripts.
- `docs/ui-style-guide.md`: UI wording, status, colour, button, and form conventions.
- `schemas/`: data contracts. Update schemas before changing dependent shapes.
- `docs/ra-nz-pilot-task.md` and `docs/ra-map-triage-guide.md`: RA-facing task and map triage instructions.
- `docs/development/`: implementation-facing notes. Keep these out of the default RA task path unless explicitly requested.
- `docs/templates/ra-historical-site-evidence/`: RA evidence-entry templates.
- `docs/master-verification-workflow-plan.md`, `docs/portal-data-entry-plan.md` and `docs/convex-task-layer-spec.md`: verification, portal and Convex task-layer plans.
- `docs/data-storage-pipeline.md`: storage policy for local caches, durable copies, tracked manifests, checksums, and provenance.
- `docs/development/convex-task-layer-setup.md`: maintainer setup notes for the Convex backend.
- `convex/`: task-map backend. It owns shared task and review state and must not write to the master database or public map exports.
- `grant/`: ignored local reporting reference; do not commit it.
- The repository is not currently accepting external pull requests while the data contracts, RA validation workflow, and map products are still stabilising. Do not recreate `CONTRIBUTING.md` unless the maintainer reopens GitHub contribution.
- GitHub Issues, Discussions, and Wiki are intentionally disabled during the pilot. `main` is protected against force-pushes and deletion.

## Core Model

- The project maps places of worship in space and time.
- The lowest-level analytical unit is a mappable site with worship-function
  state, not merely a building record.
- Functional changes are data: appeared/disappeared worship use, denomination
  changes, multi-denominational use, multi-purpose use, shared buildings, and
  split or merged worship uses must be preserved with evidence and time bounds.
- Accepted diffs are primary longitudinal data. Losses, gains, target-year
  states, density changes, and appeared/disappeared map layers must be derived
  from accepted change events and accepted-diff manifests, not from unreviewed
  snapshot comparisons alone.
- Use the wording `Nominate missing PoW`, not `Add to map`, for RA or public
  candidate intake. A nomination is a provisional claim for review; adding to
  the map happens only after validation, reviewer acceptance, export to `pow`,
  and governed rebuild.
- `site_id` tracks the mappable place. Moving congregations normally create a
  new `site_id` linked by relocation and organisation evidence.
- New Zealand is the proof-of-concept country, not the universal template.

## Stack Defaults

- Research-facing pipelines and analysis: R.
- Governed data modification: Rust (`pow validate`, `pow stage`, later diff,
  review, replay, and export).
- Python: support/API tooling only; use `uv`.
- Frontend: the current static HTML/CSS/JavaScript map products remain the
  live pilot surface, but new shared task, review, nomination, export, and
  country-configuration UI should be TypeScript-first with strict types
  wherever practical.
- Backend direction for the RA task map: Convex spike for shared live
  task/review state, exported into `pow`; no direct master writes from public
  or RA interfaces.
- Prefer strict TypeScript over new vanilla JavaScript for Convex-backed
  prototypes, live task/review workflow glue, schemas, exports, and frontend
  integrations that speak directly to Convex. Keep small vanilla JavaScript
  patches only when they are narrowly scoped to the existing static pilot page
  or avoid disrupting active RA work.
- Durable staging/storage reference: managed auth plus Rust API,
  PostgreSQL/PostGIS, and object storage when Convex is not sufficient for
  geospatial storage, media quarantine, or archival exports.
- Web-based task management may proceed only as a provisional task/review layer;
  accepted data changes still flow through `pow` validation, staging, diff,
  replay, and export contracts.

## Working Rules

- The repository is public and audience-addressed: `docs/people/` maps who reads what and states the public/private rule. Follow it for every file, commit message, branch name and pull request.
- Keep large, restricted, raw, or private data out of Git unless the repo already tracks that class of artefact and the licence permits it.
- Treat ignored local data as cache only. Before using generated data for RA tasks, analysis, public products, or publication, make sure it has durable project-controlled storage and a tracked manifest as described in `docs/data-storage-pipeline.md`.
- Use `schemas/data-manifest.schema.json` for reusable data artefacts. Global outputs should be partitioned by snapshot date, pipeline stage, and country, with SHA-256 hashes, row or feature counts, immutable version IDs, and supersession links. Manifests name build outputs by placeholder (`build-cache:<file>`, `<work>/`), never by host name or absolute local path.
- When editing or reviewing planning, schema, RA, roadmap, FAQ, or changelog documents, check nearby cross-references for drift. If documents disagree on identity rules, RA workflow, data ownership, source/licence handling, backend direction, or task/review process, reconcile them in the same change or flag the inconsistency clearly.
- When a question's answer clarifies durable project behaviour, consider whether it belongs in `FAQ.md`.
- Preserve source provenance: name, URL or file reference, licence, retrieval date, access limits, and source notes where possible.
- Treat incoming data as untrusted until validated, reviewed, and accepted through staging.
- Validate generated JSON, GeoJSON, manifests, schemas, review queues, and area summaries before replacing existing artefacts.
- For frontend changes, test the affected map page in a browser and check tiles, controls, legends, popups, and overlays.
- Every served page (except the workbench's Vite entry) carries a Content-Security-Policy `<meta>` with the hashes of its inline scripts. After editing an inline `<script>` or adding a page or an external host, run `node scripts/stamp_csp.mjs` (see `docs/development/content-security-policy.md`); CI checks it.
- Any change to contributor-portal UI (`apps/regions/*/verification.html`, `apps/regions/nz/js/verification-map.js`, portal styles, or the rapid-entry contract's RA-facing surface) must update the RA guide (`apps/guides/ra.html`) in the same change, or state in the pull request why the guide is unaffected (JB ruling, 2026-08-31).

## Public Information Boundary

- Never commit private infrastructure or internal deliberation: machine or host names, network addresses, absolute local paths (`/Users/<name>/`, `/home/<name>/`, `~/`), private repository names and paths, private bucket names, account identifiers, credentials, agent instructions, agent branch names, handover notes, execution logs, or review commentary. Where a public document needs to refer to private material, write "the project's private records" without naming it.
- Code that writes public records (manifests, reports, area summaries) must not read the host name, the user name or the home directory, and must reduce local paths to placeholders before writing.
- `node scripts/check_public_boundary.mjs` scans the tracked files for these patterns; CI runs it on every pull request, together with the commit messages and the branch name. A new or changed binary file (image, PDF, font, fixture) must be reviewed for visible content and metadata, then listed in `scripts/public-boundary-reviewed-binaries.txt`.

## Branches And Pull Requests

- Start each unit of work on one focused branch from current `origin/main`, with a descriptive name that carries no private information. Push it after its first coherent commit.
- Configure every clone with `git config --local pull.ff only` and `git config --local fetch.prune true`.
- Do not stack pull requests unless the maintainer asks for a stack.
- Keep CI green on the final head, describe the test plan in the pull request, and answer every review thread by verifying the finding against the code first.
- Give agents narrow, non-overlapping ownership: one drafts an implementation, another performs a read-only review.
- Every pull request body, review, and comment an agent writes ends with the agent's model name and version as the provider reports it. Commits need no signature.

## Useful Commands

- Rust checks: `cargo fmt --all`, `cargo test`, `cargo clippy --all-targets -- -D warnings`.
- Python setup: `uv sync`; run scripts with `uv run <script>`.
- Convex task-map backend: `npm install`, `npm run convex:dev`, and
  `uv run scripts/build_convex_task_seed.py --limit 100 --output exports/convex-task-seed/nz-sample.json`.
- Public boundary check: `node scripts/check_public_boundary.mjs`.
- R scripts: run from the repo root unless the script documents another working directory.
