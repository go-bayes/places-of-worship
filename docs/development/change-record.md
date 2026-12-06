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

## What the panel tells a contributor

Entry stays at OpenStreetMap's bar: no date is needed and worship use may be unknown. The panel says beside the reason and source fields, before saving, that a change without a reason (C2) or without a source (C1) cannot be accepted until one is given; saving stays open. A change with any failed check is shown as "cannot be accepted" with the failed checks named, never with a lane, and the backend reports no lane for it.

## The development switch

The map's runtime (`apps/regions/_shared/region-map.js`, `powPanelOn`) loads the signed-in panels, shows the map's sign-in control and calls a backend only when the configured backend is the evidence kit's loopback backend, which the kit's server writes into the copy it serves, or a backend named in `POW_PANEL_BACKENDS`. The committed list is empty and the live backend is refused even when listed, so a published build or a branch preview shows signed-out visitors and signed-in portal users the map as it was before the panels.
