# The change record and the one queue

Status: design note for the signed-in map panels (December 2026). Contract: [`schemas/change-record.v1.schema.json`](../../schemas/change-record.v1.schema.json); rules the shape cannot state: [`convex/lib/changeRecord.ts`](../../convex/lib/changeRecord.ts); fixtures: [`schemas/fixtures/change-record-v1/`](../../schemas/fixtures/change-record-v1/).

## What a change is

A change proposes new or revised claims about one place. A model's import, a contributor's edit and a reviewer's correction are the same kind of record. Each carries:

- a serial number for people and a content hash, so a repeated proposal returns the first change;
- the place's identifier (or none, for a new place) and the version of the place it was drafted against;
- its author (an import, a research assistant or a reviewer), by pseudonymous id or by model name, version and instruction hash;
- one entry per claim, each with a reason or an evidence link;
- the source's own claim, verbatim, with its record, release, licence and attribution, kept beside the project's value and never overwritten;
- the result of each of the nine checks (pass, fail, flag or not checked), with what ran it and when, and any reviewer override with its reason;
- append-only events, each with a time, an actor and a role.

## Five states

`open`, `accepted`, `released`, `declined`, `withdrawn`. The legal moves are: opened to `open`; revised (a new version of the proposal) within `open`; `open` to `accepted`, `declined` or `withdrawn`; `accepted` to `released` or `declined`. Nothing is edited in place: an acceptance and a release each name the proposal hash they concern, and a record whose proposal differs from its latest version is refused. A correction after release is a new change; a reversal is a change that restores the earlier claims.

## Rules the contract enforces

- A failed check blocks acceptance and release unless a reviewer overrides it with a reason. Only checks C1 to C7 can be overridden; the schema itself refuses an override of C8 or C9.
- An acceptance and a release record the place's version at that moment; a version other than the change's base is refused (a stale base).
- The lane follows from the checks: any hit on C8 or C9 is lane 3, a plausible duplicate (a flag on C4) or any override is lane 2, everything else lane 1. A lane 3 change is never released in a batch.

## How work done in the existing portals reaches the one queue and history

**Decision: the read path gathers both; the existing portals' writes are not changed.**

The research-assistant and reviewer portals stay as they are while contributors use them, so their mutations do not also append change records. Instead, one read path projects each portal task that has a submitted proposal into the change-record shape, beside the native change records, and the queue and a place's history are read from that one path. A decision made in the new panel on a projected change goes through the existing review and acceptance functions, so the portal sees the same outcome; a decision on a native change goes through the new functions. A reviewer therefore works one queue, whichever surface the proposal came from.

The projection maps the task layer's twelve statuses onto the five states:

| Task status or event | Change state |
|---|---|
| `open`, `in_progress`, `draft_saved`, `skipped` | no change yet (a draft belongs to its author and is not shown to others) |
| `needs_review`, `changes_requested`, `reopened`, `unresolved_note`, `provisionally_closed` | `open` |
| `reviewed`, `pi_accepted` | `accepted` |
| `exported` | `released` |
| a review decision `rejected` or `duplicate_task` | `declined` |
| the event `draft_withdrawn` | `withdrawn` |

**Why.** Appending from the portals' mutations would change the write path contributors use today, and every write added there must then be kept in step with the portals' own idempotency and rate limits. The projection adds only reads, can be tested against the task layer's existing fixtures, and is removed without a migration if the portals are later retired. Its cost is a mapping that must follow any new task status; the read path should carry a test that every value of `taskStatus` appears in the mapping, so that drift fails loudly.

**Open for the build.** Whether `provisionally_closed` and `unresolved_note` count as `open`, and how a per-item principal-investigator acceptance relates to the lead's batch release, are settled when the read path is written against `convex/reviews.ts` and `convex/acceptances.ts`.

## Relation to the existing contracts

The record adds a layer; it changes none of these. Evidence submitted through the portals stays in `evidence_versions` (`evidence-version.v1`), and a change links to those hashes. Accepted changes become events in the [change-event envelope](../../schemas/change-event.schema.json) when released. A model's check result links to its `agent-judgment.v1.1` judgment. A release freezes a `pow-export-bundle.v1` bundle, which `pow export verify` checks, and the change records its batch. In the current build each release by the lead freezes one bundle holding that change in the optional member `place_changes.jsonl` ([frozen-exports.md](frozen-exports.md#released-place-changes-place_changesjsonl)).

## Functions the panels and the import tool call

All are `placeChanges:*` on the project's backend. Every function checks the caller's role on the backend. `expectedUserKey` is the `user_key` that `session` returned when the surface opened (a panel, an editor, a queue, an import run); every proposal and every decision carries it, and the backend refuses the call when it is not the key of the account whose token made the call ("This was opened by another account…"), so a tab left open after the account changed cannot write under the new account.

Shapes used below:

- `ProposalEntry`: `{ facet, value, reason, evidence?: string[], was?: string }`. Facets: `tradition`, `denomination`, `worship_use` (`in_use`, `not_in_use`, `unknown`), `name`, `period` (a period of use, `"<start>/<end>"` in whole years, either side empty when unknown or ongoing; a place may carry several), and the older `start_year` and `end_year`. `was` is the value the surface showed before the edit, kept so that a correction can restore it.
- `Summary`: what `forPlace`, `queue` and `history` return for one change: `serial`, `place_key`, `place_label`, `location`, `state`, `lane` (null while a check fails and is not overridden), `author` (pseudonym), `mine`, `basis`, `proposal`, `source_claim`, `checklist` (each entry may carry `override: { reason, by, at }`), `decision`, `release`, `corrects` (serial or null), and `blocked`: null when the caller's next action is open, otherwise `{ reason, remedy }` in plain words (why Accept or Release is not offered, and what would open it).

| Function | Kind | Roles | Arguments | Returns |
|---|---|---|---|---|
| `session` | query | any signed-in | `{}` | `{ user_key, roles }` |
| `propose` | mutation | ra, reviewer, pi | `{ expectedUserKey, clientSubmissionId, placeKey, placeLabel?, countryCode?, location?, baseVersion, basis?, proposal: ProposalEntry[], nearbyKnown?: string[], corrects?: number, revises?: number }` (`revises`: the author's own open change this one replaces, withdrawn in the same step) | `{ serial, repeated, lane, blocked, revises, withdrawn }` |
| `correct` | mutation | ra, reviewer, pi | `{ expectedUserKey, clientSubmissionId, serial, basis, proposal? }` (a released change; without `proposal` it restores each claim's `was`) | `{ serial, repeated, corrects }` |
| `withdraw` | mutation | the author (ra, reviewer, pi, service) | `{ expectedUserKey, serial }` | `{ serial, state: "withdrawn" }` |
| `decide` | mutation | reviewer, pi (not the author) | `{ expectedUserKey, serial, outcome: "accepted" \| "declined", note, overrides?: { check: "C1".."C7", reason }[] }` | `{ serial, state, lane }` |
| `queue` | query | reviewer, pi | `{ lane?: 1 \| 2 \| 3, state?: "open" \| "accepted" }` | `{ items: Summary[], counts: { open: {1,2,3,blocked}, accepted: {1,2,3}, batch: { waiting, accepted, on_rules } } }`, oldest first within a lane; `batch` counts what `prepareBatch` would pin now |
| `release` | mutation | pi | `{ expectedUserKey, serial, note }` (one accepted change in lane 1 or 2) | `{ serial, state, place_version, bundle_id, manifest_hash, released: 1 }` |
| `prepareBatch` | mutation | pi | `{ expectedUserKey, lane: 1, sampleSize?: number }` (default 20) | `{ batch_id, lane, count, pinned: { serial, content_hash, base_version }[], sample: Summary[] }` |
| `releaseBatch` | mutation | pi | `{ expectedUserKey, batchId, verdicts: { serial, verdict: "right" \| "wrong" }[], note }` | `{ batch_id, released, on_rules, serials, bundle_id, manifest_hash, repeated }` |
| `signOffSource` | mutation | pi | `{ expectedUserKey, source, licence, attribution, note }` (`source`: the part of a claim's `record_ref` before the first colon) | `{ source, signoff_hash, by, at, repeated }` |
| `importSources` | query | reviewer, pi | `{}` | `{ sources: { source, licence, attribution, open, clean, signed_off: { by, at } \| null }[] }` |
| `forPlace` | query | any signed-in | `{ placeKey }` | `{ version, review_state, sources: { source, licence, attribution }[], changes: Summary[] }` |
| `history` | query | any signed-in | `{ placeKey }` | `{ entries: ({ origin: "change", ...Summary, events } \| { origin: "portal", task_id, state, at, summary, events })[] }` in time order |
| `record` | query | reviewer, pi, service, the author | `{ serial }` | the change as `change-record.v1` |
| `candidates` | query | any signed-in | `{}` | candidates the caller's role may see (no lane-3 or sensitive item for an RA) |
| `releaseBundle` | query | pi | `{ bundleId }` | the frozen bundle's files |
| `proposeFromImport` | mutation | service | `{ expectedUserKey, importBatchId, rows: { clientRowId, placeKey, placeLabel?, countryCode, location?, proposal: ProposalEntry[], sourceClaim: { record_ref, release, licence, attribution, verbatim }, nearbyKnown?: string[] }[] }` (at most 100 rows a call) | `{ results: { clientRowId, serial, repeated }[] }`; a repeated content hash returns the first change whatever its state |
| `importStatus` | query | service, reviewer, pi | `{ importBatchId }` | `{ import_batch_id, total, by_state, changes: { client_row_id, serial, state, lane }[] }` |
| `contributorCounts` | query | any signed-in (own row); reviewer, pi (every row) | `{}` | `{ contributors: { pseudonym, author_kind, proposed, accepted, declined, accepted_after_revision, open, withdrawn }[] }`, counted from the change records through an index by author; `accepted_after_revision` counts accepted changes that name, in `revises`, the change they replaced |
| `withdrawImport` | mutation | service | `{ expectedUserKey, importBatchId }` | `{ withdrawn }` (open changes only) |

Rules the functions hold:

- **Overrides.** `decide` with `accepted` refuses a change with a failed check unless `overrides` names every failed check with a reason; only C1 to C7 can be overridden. An override sends the change to lane 2.
- **Imports from a signed-off source.** The lead signs off an import source once (`signOffSource`: an appended record naming the source, its licence and its attribution; no state, lane or verb is added). An open import from that source whose claim names the same licence and attribution, in lane 1, with every check passing and nothing flagged, is eligible for the lead's lane-1 batch without a reviewer's acceptance; it enters through the same random sample. When the batch is released, the lead's action appends its acceptance (the decision records `on_rules` with the batch and the sign-off) and its release, so the record still moves open, accepted, released. It is released carrying review state "not yet reviewed". A research assistant's change still needs a reviewer's acceptance, and anything flagged stays in lane 2 or 3.
- **Review state.** `Summary.review_state` and each bundle row's `review_state` are "reviewed" when a reviewer or the lead accepted the change one by one, and "not yet reviewed" otherwise. A place is "reviewed" once one of its released changes is.
- **Releases on other facets.** A change drafted on an earlier version of its place stays acceptable and releasable unless a release since its base changed a facet it proposes (a period of use and the older start and end years count as one facet). The refusal names the facet.
- **No change.** A proposal entry whose value equals its `was` (ignoring case and surrounding spaces) is refused before it is saved; the panel says so beside the field.
- **Batch release.** `prepareBatch` pins every accepted lane-1 change (serial, content hash, base version) and every eligible import from a signed-off source, and draws a random sample of about 20 (all of them when fewer), which the lead reads. `releaseBatch` needs a verdict on every sampled change and refuses the batch when three or more are wrong, when any pinned change has moved (another state, another content hash, a later release on a facet it proposes, or an import's sign-off no longer covering it), or when a lane-3 change is in it. A repeated `releaseBatch` returns the first result. One bundle holds the batch. Lane 2 is released one by one with `release`; lane 3 is withheld.
- **Counts.** Every save and release returns the number written, in changes (`released`, `results.length`), so a surface reports what was saved in the user's unit.
- **Duplicates (C4).** A new place is compared with open changes, released new places and portal candidates within 50 m (through a grid index), and with the OpenStreetMap objects the caller found within 50 m (`nearbyKnown`); an edit of an existing place is compared only with other open changes on that place.

## What the panel tells a contributor

Entry stays at OpenStreetMap's bar: no date is needed and worship use may be unknown. The panel says beside the reason and source fields, before saving, that a change without a reason (C2) or without a source (C1) cannot be accepted until one is given; saving stays open. A change with any failed check is shown as "cannot be accepted" with the failed checks named, never with a lane, and the backend reports no lane for it.

## The development switch

The map's runtime (`apps/regions/_shared/region-map.js`, `powPanelOn`) loads the signed-in panels, shows the map's sign-in control and calls a backend only when the configured backend is the evidence kit's loopback backend, which the kit's server writes into the copy it serves, or a backend named in `POW_PANEL_BACKENDS`. The committed list is empty and the live backend is refused even when listed. On Cloudflare's branch preview hosts alone (a branch alias: one label under `places-of-worship.pages.dev` that is not an eight-hex deployment hash, since Cloudflare gives every deployment, production included, such a hash host), `powPanelBackend` names the preview backend (`bold-fly-61`, which holds synthetic places only), and the map's sign-in page offers the preview's synthetic accounts in exchange for a passphrase held in that deployment's environment. There the map's panel keeps its session under its own key (`powConvexAuth:preview:v1`), which the contributor portals never read, so a preview token never reaches a portal page and the portals open signed out on a preview host. On every other host, `religionmap.org` and the main `places-of-worship.pages.dev` address included, signed-out visitors and signed-in portal users see the map as it was before the panels. The kit deploys the preview with `node tools/portal-kit/preview/deploy.mjs`, which names the preview deployment in every command and stops on any mention of the live one; `deploy.mjs --check` first prepares the same overlay at the checkout's head and typechecks it without running any convex command. `preview/try-it.mjs` then runs the try-it steps and a no-fallback check (laptop and 375 px: the card's link and both portals, with no request to the live backend and the portals' key never written) on the branch preview host. Continuous integration runs the preview's browser tests on the loopback backend in Chromium and WebKit, and fails when one of them is skipped.

## Round 3 additions (backend contract, published before the build)

These signatures are added or widened; nothing above is removed. Lanes A and P build to them.

- **A new place has its own key from proposal on.** A caller still proposes a new place with `placeKey: "new"`; the backend stores it under `change:<serial>` (the key the candidate layer already returns), and `propose` returns it as `place_key`. `forPlace`, `history` and `propose` accept `change:<serial>` (a proposed or released new place) and a minted identifier such as `NZ-48-27-03914` (read as the key of the place it names). Nothing stores `"new"` any more.
- **Identifier at release.** Releasing a new place mints its identifier (`convex/lib/placeIdentifier.ts`, eight random digits and a Damm check digit; the country at registration, read by the backend from the place's point with C3's country boxes, never from the browser: the one country whose box holds the point, the stated country only where the point lies inside several boxes and one of them is the stated one, and `ZZ` where no country can be published; the release also records that country as the change's `country_code`), by the backend alone, recorded in `place_identifiers` and never reused. `Summary` gains `place_id` (the minted identifier, or null) and `generalised` (`{ precision, location }` for a lane-3 change released at a generalised location, or null; the exact `location` is then null for anyone but a reviewer or the lead).
- **`releasedPlaces`** (query, any signed-in, `{}`): `{ places: { place_id, place_key, label, tradition, denomination, worship_use, location, precision, country_code, review_state, sources }[] }`, the released new places with their current released values, for the signed-in overlay. A lane-3 place carries only its generalised location and its `precision`.
- **`queue`** widens to `{ lane?, state?, cursor?: string | null, pageSize?: number }` (page size 50 by default, at most 200). It returns `{ items, counts, pages }`: `pages["<state>:<lane>"] = { continue_cursor, is_done }` for each lane read; pass `cursor` with `lane` and `state` named to read the next page of that lane. `counts` keeps its shape and is exact at any size (a counter row for each state and lane, moved in the same transaction as the change). There is no fixed cap.
- **Counts are the viewer's** (repair of round 3). In `queue`, `counts.open[lane]` counts only the open changes the viewer can decide; a change the viewer proposed, one with a failed check, and one a later release on its place overtook (marked `stale` on the record when that release happens) are counted under `counts.open.blocked` ("Cannot be accepted yet") and are not listed when a lane is read by name. Counters are kept for each author too, so the viewer's own changes are subtracted exactly.
- **`prepareBatch`** returns `sample_seed` as well: the sample is drawn by a seeded shuffle from that seed, recorded on the batch, so the draw can be repeated from the pinned list.
- **`releaseBatch`** releases every pinned change except those the lead marked Wrong. Each Wrong change returns to its lane as `open`, with the lead's verdict recorded as its decision (outcome `returned`, the batch and the note) and an appended `returned` event; a returned import needs a reviewer before it can enter a batch again. Three or more Wrong still refuses the whole batch. It returns, besides the fields above, `returned` (a count), `returned_serials` and `message`, e.g. "Released 19 changes; 1 marked wrong returned to the queue".
- **`decideLane3`** (mutation, pi only, one change at a time): `{ expectedUserKey, serial, action: "release" | "withhold", precision?: "1km" | "10km", reason }`. `release` accepts (when open) and releases a lane-3 change at a generalised location, rounded to 0.01 degree ("1km") or 0.1 degree ("10km"), writing a one-change bundle that carries the generalised location only; `withhold` declines it with the reason, marked withheld. Returns `{ serial, state, place_id, generalised, bundle_id, manifest_hash, released }`. Lane 3 is never in a batch; `release` and `decide` refuse to accept or release lane 3.
- **`contributorCounts`** takes `{ mine?: boolean }`. A contributor without the reviewer role always reads their own row only; a reviewer or the lead reads every row, or only their own with `mine: true`. Each row gains `decided` (accepted plus declined, the denominator of accepted over decided) and `withheld` (lane-3 changes the lead withheld, counted in neither).
- **`importStatus`** rows gain `place_key` and `place_id`, and `proposeFromImport` results gain `place_key`, so the import tool can follow a new place from proposal to its identifier.
- **C9.** The sensitivity screen no longer reads the place's own name (the label, a proposed name, a source claim's name): "Te Hāhi o te Wairua Tapu" passes. "private residence", "wāhi tapu", "do not publish" and the other words in reasons, the basis and the source's other words still flag.

## Round 4 additions (backend contract)

- **Lane 3 releases no personal detail.** A change whose personal-details check (C8) flagged or failed is never released, in any lane: `release`, `releaseBatch` and `decideLane3` refuse it, and the lead may only withhold it; its author can withdraw it and propose it again without the detail. Every change summary carries `withhold_only: { reason, remedy } | null`, set on an open or accepted lane-3 change that holds a personal detail or has no location to generalise.
- **A lane-3 bundle row carries nothing typed.** `proposal` holds `{ facet, value }` only; there is no `basis`; `source_claim` keeps `record_ref`, `release`, `licence` and `attribution`; checklist entries are `{ check, result, by, at }`, and an override's reason is replaced by fixed words. `pow export verify` refuses a lane-3 row carrying reasons, evidence links, earlier values, a basis, the source's verbatim claim, check notes, an override reason or notes, and refuses any row with a C8 flag or failure.
- **C6 checks the denomination.** A `denomination` must be a code, an OpenStreetMap word or a label of `schemas/denomination-taxonomy.json` (any case), or `unknown`; otherwise C6 fails with "choose a denomination from the list". The list is written to `convex/lib/denominations.generated.ts`, and a node test fails when it and the taxonomy differ.
- **Read at any size.** `candidates({ cursor?, pageSize? })` and `releasedPlaces({ cursor?, pageSize? })` page when given a cursor (`null` for the first page), returning `continue_cursor` and `is_done`; without one they read every row through an index, with no cap. `importSources`, `contributorCounts` and the queue's counts read counter rows (`place_change_counts`) moved in the same transaction as each change, never the changes themselves. Counters for changes written before these keys existed would need a one-off recount before a deployment holding such changes.
- **"Cannot be accepted yet" pages.** `queue({ blocked: true, cursor?, pageSize? })` lists the viewer's blocked changes (a failed check or a later release, read through the `by_count_key` index, then the viewer's own open changes), each with its `blocked` reason and remedy, in pages whose total is exactly `counts.open.blocked`; the next page's cursor is `pages.blocked.continue_cursor`.

## Round 4 repair: what a release bundle publishes

This section supersedes the lane-3 rule above ("A lane-3 bundle row carries nothing typed") for every lane.

- **No text a person typed reaches a release bundle.** A row of `place_changes.jsonl` is built from allow-lists (`convex/lib/placeChangePublic.ts`) and carries only these fields: `change_serial`, `place_key`, `place_id`, `place_label`, `country_code`, `location` (`lat`, `lon`), `location_precision`, `base_version`, `content_hash`, `author` (a pseudonym), `author_kind`, `proposal`, `source_claim`, `checklist`, `lane`, `state`, `review_state`, `corrects`, `decision` (`outcome`, `by`, `at`, `decision_hash`), `release` (`by`, `at`, `place_version`, `release_hash`, `batch_id`, `generalised` with `precision` and `location`), `events` (`kind`, `by`, `role`, `at`, `event_hash`) and `created_at`.
- **Proposal entries** carry `facet` and either `value` (a tradition, worship use or denomination from the project's lists, a year, a period, or a place's name) or `value_hash` (a value outside its list, which a reviewer may have accepted by overriding C6: published as its SHA-256 only), and `evidence`: links that are plain `http(s)` URLs with no account part and whose decoded text holds no personal detail; any other link is dropped.
- **Source claims** carry `record_ref`, `release`, `licence` and `attribution`. **Checklist entries** carry `check`, `result` and `overridden: true` when a reviewer overrode a failed check.
- **Kept on the backend** (readable by reviewers and the lead only): reasons, the basis, earlier values (`was`), notes on decisions and releases, override reasons, check notes, a model's notes, and the source's verbatim claim.
- **A place's name** (`place_label`, or an entry of facet `name`) is the one typed value published, in lanes 1 and 2 only, after C8 has screened it. A lane-3 row carries `place_label: null`, no `name` entry and no evidence links.
- **C8** reads the forms an RA types: an email written with `@`, `[at]` or "at … dot", telephone numbers with spaces, dots, hyphens or brackets in New Zealand, international and North American forms, and words about a person's home; it reads links decoded as well as written.
- **`pow export verify`** refuses any row carrying a field outside these lists, by name at each level (for example `proposal[].reason`, `basis`, `checklist[].note`, `checklist[].override`, `source_claim.verbatim`, `decision.note`), a facet value outside its vocabulary, a link that is not a plain URL or reads as a personal detail, a lane-3 label, name or link, and, as before, any row with a C8 flag or failure.
- **Countries are ISO codes.** A stated country is read as its ISO alpha-2 code (`UK` is `GB`, as Natural Earth names it); C3 tests the point against that country's outline and does not fall back to a box for the United Kingdom, and `propose` stores `GB`.
- **The model toggle.** Each reading is claimed just before it is sent, under the toggle row that turned judging on (`place_change_readings` gains the statuses `sent` and `discarded`). Turning judging off cancels every reading not yet sent; an answer that returns after judging was turned off, or off and on again, is marked `discarded` and applies nothing, and that change is not sent again.

## Round 5 additions (backend contract)

**A name a person typed (`convex/lib/placeNames.ts`).** A new place's label and every proposed `name` are typed names. A change carrying one is in lane 2 at least, never lane 1, whoever sets its lane. A reviewer or the lead, not the author, confirms the names as shown with `confirmName({ expectedUserKey, serial, names })` before `decide` accepts the change; `release` and `releaseBatch` refuse an unconfirmed name. An import's label or name equal to its source claim's `verbatim.name` (the source's own published name field) is not a typed name and may go out on the rules. An existing place's label is a copy the browser sends and is never published. A bundle row and the signed-in overlay publish a name only when it was confirmed or is the source's own, outside lane 3, and when the name screens find nothing. C8 reads a place's names for a street address, a care-of form, five or more digits, a number in words, a household word or a person by title; a hit is lane 3. `pow export verify` refuses a `place_label` or `name` value that reads as any of these. Change summaries carry `name_to_confirm: string[] | null` and `name_confirmed: { by, at } | null`.

**A batch released in steps.** `releaseBatch` keeps its arguments and stays one action by the lead. A batch of more than forty changes answers `status: "releasing"` at once; scheduled steps then check every pin a page at a time (a moved pin or a withdrawn sign-off refuses the batch before anything is released), release the pins a page at a time, write `place_changes.jsonl` a few pages at a time with its hash carried between steps (`convex/lib/sha256Stream.ts`), and seal the one frozen bundle. Each step stays under the backend's 1 s limit. `batchRelease({ batchId })` reads where a batch stands: `prepared`, `releasing` (with `done`, `total` and `message`), `released` (the result `releaseBatch` gives) or `refused` (nothing released, with the reason). A pin someone moved between the check and its page's release is left as it is and listed in `skipped`. The kit runs a batch of 502 and of 5,000 in its own step after the browser tests.

**Withdrawing a sign-off.** `withdrawSignOff({ expectedUserKey, source, licence, attribution, reason })` (the lead) marks the sign-off withdrawn. From then the source's imports are not taken on the rules, and a prepared batch holding them is refused with the reason. `importSources` shows `withdrawn: { by, at, reason } | null`; signing the source off again makes a new sign-off.

**A contributor's own page.** `contributorPage({})` returns the caller's pseudonym, display choice, counts with the decided denominator, a calendar of proposals and acceptances by UTC day over 371 days, how many people contribute, and their standing band (1, 5, 10, 25 or 50 per cent by accepted changes) only once twenty or more people contribute. `setContributorDisplay({ expectedUserKey, display: "shown" | "hidden" })` records the choice. No other person's figures are returned.

**The kit.** `run.mjs --fresh` (or `POW_KIT_FRESH=1`) deletes the kit's backend state before the backend starts.
