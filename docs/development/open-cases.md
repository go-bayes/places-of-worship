# Open cases: the backend contract

Status: round 1 draft, 8 December 2026. This page is the contract between the map (`apps/regions/_shared/open-cases.js`), the backend (`convex/openCases.ts`), the import tool (`tools/open-cases/import.mjs`) and the checks (`convex/openCases.node-test.mjs`, `tools/portal-kit/browser/open-cases.node-test.mjs`). Change it in the same commit as any code that changes the shapes below.

An **open case** is a place that someone has put forward and nobody has checked yet: a lead from a source the project read, or a nomination from a signed-in contributor. Open cases are drawn in one combined layer with possible and former places. The layer is off by default, and the data panes never count it.

## 1. The screen (one function, every path)

`convex/lib/openCaseScreen.ts` exports `screenOpenCase(input)` and `OPEN_CASE_SCREEN_VERSION` (now `open-case-screen.v2`). `crates/pow-cli/src/export.rs` mirrors it as `open_case_screen`. Both read the same synthetic fixture table, `schemas/fixtures/open-case-screen.v2.json`, and must agree on every row.

Input (all fields structured; nothing is free text except the name and the area label, which are screened):

| field | type | notes |
|---|---|---|
| `name` | string | the place's name as given |
| `area_label` | string or null | a locality ("Taupō"); screened as a name |
| `tradition` | string | one of `TRADITIONS` in `convex/lib/placeChangeChecks.ts` |
| `country_code` | string | ISO 3166-1 alpha-2 |
| `location_precision` | `exact` \| `street` \| `area` \| `reviewer_placed` | |
| `venue_type` | string or null | `worship_building`, `marae`, `whare_karakia`, `shared_venue`, `home`, `unknown`, or null |
| `source_withholds` | boolean | the source asks that the place not be published |
| `sensitivity_queue` | string or null | the source's sensitivity queue; `"private"` (for example an attack report) holds |
| `worship_prohibited` | boolean | the source reports that worship there is prohibited or concealed |

Output: `{ version, outcome: "public" | "held", codes: string[] }`. The screen **fails closed**: any field it cannot classify holds the case.

Held (each with its code):

- `private_home`: venue type `home`, or a name or area label that reads as a home, a household, an address or a person (`rulesLabelScreen` and the contact-detail screens in `convex/lib/placeNames.ts` and `convex/lib/contactDetail.ts`).
- `source_withholds`: the source withholds the place.
- `sensitivity_private`: `sensitivity_queue` is `"private"`, or any value the screen does not know.
- `worship_concealed`: `worship_prohibited` is true.
- `jurisdiction_not_cleared`: the country is not on `OPEN_CASE_COUNTRIES` (now `NZ` only). A country is added only after its withholding rules are reviewed, so a jurisdiction where worship is prohibited or concealed is held by default.
- `unclassifiable`: a missing or unknown tradition, precision, venue type or country, or an empty name.

Marae and whare karakia pass (venue types `marae` and `whare_karakia`, and names of the form "Te Whare Karakia o …" or "… Marae"). A community may ask the project to mask, jitter or remove such a place (section 5).

Every case stores the screen's `{ version, outcome, codes, at }`. The public query and both exports serve a case only when its stored version equals `OPEN_CASE_SCREEN_VERSION` and its outcome is `public`; a case screened under an older version stays out until it is screened again.

The screen runs on: the import of leads (`openCases.importLeads`; `placeChanges.proposeFromImport` makes no open case), a nomination (`openCases.nominate`, and `placeChanges.propose` for a new place, whose change becomes a linked case), every edit of a case (`openCases.edit`, and a reviewer's restore in `openCases.settle`), the public query, and both exports. A case linked to a place change leaves the layer once that change is withdrawn, declined or released.

## 2. Placement

`location_precision` is stored on every case, with `placement: { method, by, at, source }`:

- `exact`: a point from the source or the nominator's map tap. Drawn as a normal open-case mark.
- `area`: only a locality is known. The point is the area's centre from the project's own area frame, with `radius_m` by the area's size (`AREA_RADIUS_M`): 2,500 m for a suburb; 4,000 m for a locality or a town of 1,000 to 10,000 people; 8,000 m for a town of 10,000 or more. A nomination at area precision takes 4,000 m. Drawn as an area mark with a count and a list, never as a pin.
- `reviewer_placed`: a reviewer placed the point by hand from the evidence.
- `street`: the street is known, no point. The point is the street's centroid, taken from street geometry the project already holds (placement method `street_centroid`, with `street_source` naming the dataset), or the area's point (`area_point`). Served with `draw: "hollow_pin"` (`STREET_DRAWN_AS` in `convex/lib/openCaseScreen.ts`): a hollow pin that shows its uncertainty circle (`radius_m`) when clicked.

No geocoding by any service or library, on any path.

## 3. The public query

`openCases.inBounds({ west, south, east, north })`, unauthenticated. Returns `{ screen_version, cases }`, at most 500 cases. Each case carries exactly these keys (a test asserts the set, `OPEN_CASE_PUBLIC_KEYS`):

| key | value |
|---|---|
| `case_id` | `"oc-<serial>"` |
| `name` | string, or null when a community asked to mask it |
| `tradition` | one of `TRADITIONS` |
| `location_precision` | `exact` \| `street` \| `area` \| `reviewer_placed` |
| `draw` | `point` \| `area` \| `hollow_pin` |
| `centre` | `{ lat, lon }`, generalised when a community asked to jitter |
| `radius_m` | number, 0 for `point` |
| `area_label` | string or null |
| `reasons` | reason codes (section 4) |
| `credit` | `{ kind: "source" \| "contributor" \| "anonymous", label: string \| null }` |
| `origin` | `lead` \| `nomination` |
| `status` | `unverified` \| `uncertain` \| `historic`; a nomination is `unverified`, and a case stored without one reads as `unverified` |
| `opened` | ISO date (day only) |

Nothing else leaves the backend: no author, no account key, no evidence link, no source row, no free text. On religionmap.org the map never calls this query (`powPanelOn` stays inert there); the preview reads it from its own preview backend.

## 4. Reason codes

| code | the card says | what settles it |
|---|---|---|
| `not_yet_checked` | Nominated, not yet checked | a reviewer checks the nomination |
| `location_coarse` | Only the area is known | a street address or a point from someone who knows the place |
| `location_street` | Only the street is known | a point on the street |
| `evidence_thin` | One weak source | a second source, or someone who attends |
| `name_unconfirmed` | The name is not confirmed | the place's own sign, website or notice |
| `status_unknown` | Not known whether worship still happens here | a current service time, notice or visit |
| `identity_unresolved` | May be the same as a place already on the map | someone who knows both places |

## 5. Mutations

- `openCases.nominate`: any signed-in identity, invited or not. Arguments are structured only: `name`, `tradition`, `country_code`, `location`, `location_precision`, `area_label`, `venue_type`, `credit_kind` (`contributor` or `anonymous`), and `helpsCase`, the open case whose "Can you help?" the nomination answers (stored as `helps_case_serial`; an unknown or malformed case is refused). A case that passes the screen is public in the same transaction; a held case is invisible publicly and its author reads "Waiting for a reviewer" and what they can still change (its name, tradition, area or kind of place), never the reason it waits. Limits: `nominationPerAccount` (10 an hour), `nominationGlobal` (200 an hour), and at most `OPEN_CASE_ACCOUNT_CAP` (5) unsettled public cases per account; over the cap a new nomination is held, not refused.
- `openCases.edit`: the nominator changes a case's structured fields; the screen runs again.
- `openCases.mine`: the caller's own cases with their status words ("On the map as not yet checked", "Waiting for a reviewer", "Hidden while a reviewer looks at a report", "Settled by a reviewer"), what a held case's author can still change, and `helps_case` where the nomination helps another case.
- `openCases.report({ caseId, reason })`: signed in, the case is hidden pending review in the same transaction; signed out, the report only queues. Limits: `reportPerAccount` (20 an hour), `reportGlobal` (300 an hour).
- `openCases.requestChange({ caseId, kind })`: `kind` is `mask`, `jitter` or `remove`. Anyone may ask; the request queues. A reviewer applies it with `openCases.applyRequest`, and from then on it holds on every path: the query, the card, the list, the import (a removed source reference is held on import) and both exports.
- `openCases.settle`: a reviewer settles a case (confirmed, declined or withdrawn), which takes it off the layer; restores a hidden or held case (the screen and, for a linked case, its change's C8 and C9 still decide); or holds it.
- `openCases.reviewQueue`: held and hidden cases, queued reports and queued requests, for reviewers.
- `openCases.importLeads({ source_id, cases })`: the service account loads up to 100 leads a call, in the shape `tools/open-cases/import.mjs` plans; each is screened first, its placement method must suit its precision (`exact`: `source`; `area`: `area_point`; `street`: `area_point` or `street_centroid`), or it is held as unclassifiable, and a source reference a community asked to remove is held; a lead not rated `yes` or `probably` refuses the call. Each lead carries its `status` (`unverified`, `uncertain` or `historic`), which is stored; a historic lead at any precision but `area` refuses the whole call, as the import tool refuses the file. The import tool sends only leads rated yes or probably.

Case states: `open` (public when its screen passes), `held` (waiting for a reviewer: the screen held it, its account is at the cap, or a reviewer held it), `hidden` (a signed-in report hid it), `settled`. A held case stays held until a reviewer settles or restores it; an edit never moves it onto the layer.

## 5a. Failing closed, revisions, freshness, credit and the import gate

- Fields. A missing or null `venue_type`, `source_withholds`, `worship_prohibited` or `sensitivity_queue` holds the case. A flag lets a case out only when it is plainly `false`; a queue only when it is `none` or `public`.
- Unknown venue. The screen's policy `unknown_venue` is `"area_only"` by default: a venue that is missing, null or `unknown` is public at area precision only, jittered, with a radius of at least 5 km and the reason `venue_unknown`, whatever precision it arrived with (an area case included: its centre is snapped and its radius raised to 5 km); it is never a point or a street pin. A deployment that sets `OPEN_CASE_UNKNOWN_VENUE=hold` holds such a case for a reviewer with the code `venue_unknown` instead. A home is held under either policy.
- Linked changes. `placeChanges.propose` opens its case only when the change's location and sensitivity checks (C8, C9) pass as well as the screen; otherwise the case is held. A revision keeps its place's case (the same case serial), so every applied community request carries over to the revised change. The place's case is found by following the revision chain back (`revises`, change by change) to the first change that has one, so a revision without a location keeps the chain: the case follows it and is held for a reviewer, and a later revision never opens a second case for the place. A reviewer's restore (`openCases.settle`) and an author's edit run the linked change's C8 and C9 with the screen; a C9-flagged proposal, or one whose change cannot be found, stays held under either policy.
- Freshness. `openCases.epoch()` and `inBounds` return an epoch: the screen version and a digest of what the public cases are made of (each open case's stored row as it stands, whether its linked change is still open, the applied requests and the screen policy). The epoch query screens and projects no case, so a freshness check costs one read of the open cases' index; a change that leaves the public cases as they were may still move the epoch, which costs one extra fetch. The map asks for it on a pan inside the bounds it holds, on a return to the tab, when the layer is switched back on and once a minute; when it has moved, the map drops its cached bounds, fetches again, and redraws or closes (with a word to a screen reader) a card or list whose case changed or left the layer. If that fetch fails, the map hides every case it holds (they were drawn before the epoch moved) and closes their card, then tries again after 1, 2, 4, 8, 16, 30 and then every 60 seconds (`RETRY_MS`) until a fresh read succeeds.
- Credit. A source is credited by a key from a fixed table (`SOURCE_CREDIT_LABELS` in `convex/lib/openCaseContract.ts`: `public_directory`, `denomination_list`, `news_report`, `community_listing`, `project_search`, `synthetic`), and its public label comes from the table only. No free text or address is accepted at import, at nomination or in the projection.
- Import gate. `openCases.importLeads` refuses unless the deployment's environment sets `OPEN_CASE_IMPORT_ENABLED=1`, which is set on the preview deployment and the kit's loopback backend only. `tools/open-cases/import.mjs --apply` sends the planned calls to the preview only: every deployment indicator (each `--deployment` and `--url` flag, `CONVEX_URL` and `CONVEX_DEPLOYMENT`) must be present and name it, and the service token is read from `OPEN_CASE_SERVICE_TOKEN`. The preview sets no `OPEN_CASE_UNKNOWN_VENUE` (the default, `area_only`, applies); `hold` is for a deployment that wants every unclassified venue reviewed first.
- Ratings. `importLeads` itself refuses a lead whose `rating` is not `yes` or `probably` (an unrated or unclear lead included), and the whole call writes nothing; the import tool sends the rating.
- Import shape. A lead's `credit` is `{ kind: "source", key }` with a key from the credit table, and nothing else. `placement.street_source`, when given, is the street dataset's identifier as a string (at most 200 characters), never an object; `placement` carries no other key beside `method`, `by`, `at` and `source`.
- Status. A historic case is drawn with the possible and former places under the one switch, as an area only, with the possible or former ring's two strokes (slate over white) in place of the open-case edge, and its card reads "Worship here in the past, not yet checked". A stored historic case finer than an area, or a status off the list, is kept off the layer and out of the full export, and `pow export verify` refuses such a row.
- Uninvited accounts. A signed-in account the project has not invited is offered "Nominate missing PoW" in the contribute panel (a pin, then a structured form calling `openCases.nominate`), reads its nomination's status at once, and has no other tool. "Can you help?" on a case's card attaches the case to the pin's nomination (`helpsCase`). Once a nomination is sent the layer reads the cases again, so the author's case shows if it is public, and the form lists the author's nominations (`openCases.mine`) with the state of each. Signed out, "Can you help?" and the contribute panel's missing-place route say "Sign in to nominate" (the panel's note reads "Sign in to nominate a missing place."); the invitation wording stays only where no backend takes nominations.

## 6. Exports

`openCaseExportRows(cases, requests, scope, policy)` in `convex/lib/openCaseContract.ts`, served to reviewers by `openCases.exportRows({ scope })`:

- `scope: "analysis"` (the default) returns no open cases.
- `scope: "full"` is built from the stored case, not the public projection: each open case whose stored screen is current and public, whose withholding fields are clear and that no community asked to remove, with `state: "open_case"`, its reasons, its withholding fields, the community requests applied to it (`community_requests`), its credit key and label, and masks and jitter applied (a masked case has `name: null`). The keys are `OPEN_CASE_EXPORT_KEYS`.

A frozen batch created with `createExportBatch({ openCaseScope: "full" })` carries `open_cases.jsonl` and `open_case_scope: "full"` in its manifest; any other batch neither declares nor serves the member. The full export runs the screen again on each case's text and fields at export time, beside its stored clearance. A frozen bundle is served with its open cases only while no community request applied since the freeze covers one of them (a remove; a mask on a row that names the place; a jitter on a row not generalised): otherwise `getExportBundle` leaves `open_cases.jsonl` out, sets `open_cases_withheld` and `processing_allowed: false`, and the batch must be exported again. `pow export verify` refuses a manifest with `open_case_scope: "full"` that does not list `open_cases.jsonl`.

`pow export verify` refuses an analysis bundle that lists `open_cases.jsonl`, and in a full bundle refuses a row the mirrored screen holds (after NFKC normalisation, as in TypeScript), a withholding field that is not clear, a community request other than mask and jitter, a masked case that is named, a jittered or unknown-venue case not at area precision of 5 km or more, and a credit outside the table. `schemas/fixtures/open-case-export-rows.v2.json` holds rows the TypeScript exporter writes, which `pow export verify` must accept; the shared screen table and the kit's sentinels run on both sides.

## 7. Tables (additive)

`open_cases`, `open_case_reports`, `open_case_requests` in `convex/schema.ts`. No existing table or field changes.

## 8. Data

Tests, fixtures and CI use synthetic places only. Real leads reach the preview backend only after the withholding check passes.
