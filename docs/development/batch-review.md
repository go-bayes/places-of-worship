# Batch review on the preview: the API contract

Status: round 2 of the batch-review climb, December 2026. Lane B owns the names in this file; the panel, the import entry and the return tool build to it. A change to a name or a shape is made here first, in the same commit as the code.

The batch review lets a reviewer or the project lead read the cards of a frozen review batch in the signed-in portal on the hosted preview and decide them. The preview never exports or releases anything: decisions return to the batch's own decision record through a private tool, which recomputes everything that matters from the frozen batch.

## Tables (new, additive)

No existing table, field, index, validator, route, auth rule or cron changes.

### `batch_review_batches`

| Field | Type | Meaning |
|---|---|---|
| `batch_id` | string | The frozen batch's id, for example `kit-source batch-01`. |
| `source_id` | string | The source the batch was built from. Stored and shown only: no rule on the backend reads it. |
| `label` | string | The launcher name shown in the batch list. |
| `manifest_hash` | string | The frozen batch manifest's hash, stored unchanged. |
| `screen_code` | {commit: string, dirty: false} | The private code that issued the card hashes, pinned at import. |
| `card_count` | number | Cards in the batch. |
| `licence` | {status: string, line: string} | The licence status (`accepted`, `needs_review`, ...) and the line shown on each card. |
| `review_location` | `"local"` or `"preview"` | Where the batch is reviewed. Every write refuses a batch claimed `local`. |
| `hold` | {reason, entry_hash, at, actor} or null | A standing Hold batch. |
| `signoff` | {entry_hash, at, draw} or null | A group sign-off made on the preview. |
| `counts` | {needs_you, ready, other, decided, later} | Kept by every write; defined under `listBatches`. |
| `prior_draws` | number | Sample draws already recorded for the batch before import; the next preview draw is numbered after them. |
| `policy` | {coordinates_withheld, group_signoff_allowed, release_allowed, licence_status} | Set by the private import, which alone knows the source. `coordinates_withheld`: every card is name-only, with no coordinate and no map. `group_signoff_allowed`: false refuses the group sign-off. `release_allowed`: false means no yes is released on return. `licence_status` equals `licence.status`; a status of `needs_review` refuses the group sign-off and every release whatever the flags say. |
| `imported_at` | number or null | Set when the last import page arrives and the digest checks; null means the import is incomplete and the batch is not shown. |
| `import_digest` | string | `sha256:` over the canonical JSON array of the batch's `preview_card_digest` values in `seq` order. |
| `head_hash` | string or null | The `entry_hash` of the batch's last entry. |
| `entry_count` | number | Entries in the batch's chain. |

### `batch_review_cards`

| Field | Type | Meaning |
|---|---|---|
| `batch_id`, `candidate_ref`, `seq` | string, string, number | `seq` is the 1-based order of the local screen. |
| `card_hash` | string | The private card hash, stored unchanged and echoed by every write on the card. |
| `preview_card_digest` | string | `sha256:<hex>` over the RFC 8785 canonical JSON of `card` (the `objectHash` of `convex/lib/canonicalJson.ts`). The import recomputes and refuses a mismatch. |
| `card` | object, below | The redacted card as shown. |
| `group` | `"needs_you"`, `"ready"` or `"other"` | The local screen's group at import. |
| `flags`, `holds` | string[] | As in the frozen batch. |
| `needs_evidence_on_yes` | boolean | A yes needs evidence (a hold, a flag or no fresh judgment). |
| `release_on_yes` | boolean | The place is held only for classification: a yes with evidence releases it in full, marked provisional, when returned. |
| `sample` | `"eligible"`, `"would_be"` or null | Whether the card is in the sign-off population (eligible), or would be once the licence is accepted. |
| `decided`, `standing_hash`, `later` | disposition or null, string or null, boolean | The card's standing state, kept from its entries by every write. |

The `card` object:

```
{
  kind: "standard",
  name: string,
  municipality?: string,
  location?: { lat: number, lon: number },
  tiles: "allowed" | "barred",                   // barred only by a ground about the place's location
  guides: {
    status: "draft",
    why: string[],                                // "Why you're seeing it"
    why_short?: string[],                         // each why line's short label (at most 8 words), at the same place
    how: { id: string, text: string, short?: string }[], // "How to check": the ids are the tick-box ids; short: the card's label
    dont: string[]                                // "Don't rely on"
  },
  details: { label: string, value: string }[],    // everything else, folded under "More about this card"
  links: { label: string, url: string }[]         // never a map link on a card whose coordinates are withheld
}
```

A card whose coordinates are withheld (its own or its batch's `policy.coordinates_withheld`) is `{kind: "name_only", name, municipality?, guides, details, links}`: its validator has no `location` and no `tiles` field, the panel shows no map, and the import refuses such a card that is not name-only or whose text holds a coordinate, a degree sign or a map link (`locationLeak` in `convex/lib/batchReviewChain.ts`). A batch that withholds coordinates needs every card to withhold them, and only such a card may be name-only. Evidence, a name edit or a hold reason typed on such a batch is refused on the same test, and a location correction is refused.

Each card row also carries `policy` {coordinates_withheld, release_allowed, group_signoff_allowed?, licence_status?} from the private import; a card with `release_on_yes` needs `release_allowed` on both the card and its batch.

### `batch_review_entries`

One append-only chain per batch, holding every kind of entry.

| Field | Type | Meaning |
|---|---|---|
| `batch_id`, `seq` | string, number | `seq` is 1-based and gapless within the batch. |
| `candidate_ref` | string or null | Null for batch entries (hold, sign-off, draw). |
| `kind` | see below | |
| `payload` | object | Per kind, below. |
| `parent_hash` | string or null | The previous entry's `entry_hash`; null only for `seq` 1. |
| `entry_hash` | string | `objectHash({schema: "batch-review-entry/1", batch_id, seq, candidate_ref, kind, payload, parent_hash, actor, at, client_key})`. |
| `actor` | {user_key, initials, role} | `user_key` is the portal pseudonym; the return tool maps it to the reviewer id. |
| `at` | number | Milliseconds since the epoch, server time. |
| `client_key` | string or null | The browser's idempotency key. |

Kinds and payloads:

- `disposition`: {card_hash, preview_card_digest, disposition, note, checks_ticked, name_edit|null, location_edit|null, replaces|null, review_state, release_on_return, licence_status, surface: {name: "preview"}}. `disposition` is `agreed` (y), `disagreed` (n) or `not_considered` (u), the local screen's words. `review_state` is `confirmed` for agreed and disagreed and `unconfirmed` for not_considered. `release_on_return` is true for a yes with evidence on a card with `release_on_yes`, and never on a Mexican card.
- `correction`: {supersedes, by}: written straight after a disposition that `replaces` an earlier one, naming both entry hashes. Nothing is rewritten.
- `later`, `later_undone`: {card_hash, preview_card_digest, note}. The card stays in Needs you until it is decided or the park is undone.
- `hold`, `hold_undone`: {reason}.
- `sample_draw`: {draw, n, seed, population_kind, population_size, refs}.
- `batch_signoff`: {draw, sample_results, wrong, candidates_signed, signoff_key}. `candidates_signed` is the draw's population less the cards marked wrong in the sample, which go back to one-by-one review (the local rule): a Ready card marked wrong moves to Needs you. `signoff_key` is `objectHash({schema: "batch-review-signoff/1", batch_id, draw, candidates_signed})` with `candidates_signed` sorted: the same sign-off gives the same key however often it is sent or returned, so the return can refuse a second record for it. Earlier sign-offs without the field stay valid.

Later and Hold are events, never dispositions.

## Queries

All queries need a signed-in reviewer or lead. A batch not on the deployment's allow-list, or whose import is incomplete, is invisible to every read: `listBatches` leaves it out, `batchCards` returns no cards, `card` returns null, `cardHistory` and `batchHistory` return no entries, and `verifyChain` and `sampleDraw` answer "This batch is not on the preview."

- `batchReview:listBatches` {} → [{batch_id, source_id, label, card_count, licence, review_location, hold, policy, coordinates_withheld, counts: {needs_you, ready, other, decided, later}, head_hash, entry_count}], only the batches on the allow-list. `needs_you`, `ready` and `other` follow the local screen's list groups (`history.list_group`; Ready is its "Settled: nothing needs a read"): a card stays in the group the import gave it until a yes or a no moves it to `other`; a can't tell leaves it where it was, as a skip does on the local screen; a preview sign-off moves the cards it signed out of Ready. A card parked with Later moves from Ready to Needs you until the park is undone; a parked Needs you card stays there. A Ready card marked wrong in a preview sign-off's sample, and so not signed, moves to Needs you. `decided` counts cards with a standing disposition of any kind; `later` counts cards parked with Later.
- `batchReview:batchCards` {batch_id, after_seq?, limit? (≤ 200, default 100), group?} → {cards: [{candidate_ref, seq, name, municipality, group, list_group, flags, holds, card_hash, preview_card_digest, decided: disposition|null, standing_hash: string|null, later: boolean, signed: boolean, sample_wrong: boolean, needs_evidence_on_yes, release_on_yes, coordinates_withheld}], next_seq|null}. `signed` is true for a card a preview sign-off covers; `sample_wrong` for a card its sample marked wrong (not signed). Slim: no guides or details, but enough to decide the card before its full row arrives: `standing_hash` is the entry a new answer must name in `replaces`, `needs_evidence_on_yes` and `coordinates_withheld` give the evidence and location rules.
- `batchReview:card` {batch_id, candidate_ref} → the stored card row (including `decided`, `standing_hash` and `later`) with `signed`, `sample_wrong` and `list_group` as the slim rows of `batchCards` give them, `licence`, `review_location`, `standing` (the standing disposition entry or null) and `later_entry` (the card's later entry while it is parked; null once a decision or an undo has ended the park).
- `batchReview:cardHistory` {batch_id, candidate_ref} → entries for the card, newest first.
- `batchReview:batchHistory` {batch_id, before_seq?, limit? (≤ 200, default 50)} → {entries, next_before_seq|null}, newest first.
- `batchReview:verifyChain` {batch_id} → {ok: true, count, head_hash} or {ok: false, count, first_break: {seq, reason}}.
- `batchReview:sampleDraw` {batch_id, draw?, n? (1 to 200, default 20)} → {draw, n, seed (decimal string), population_kind, population_size, refs (sorted), recorded}. The rule is `sample_settled`'s: seed = int(sha256("first-batch-sample|" + batch_id)[:16], 16) + (draw − 1); Python's `random.Random(seed).sample(sorted population, min(20, size))`, ported in `convex/lib/pyRandom.ts`. The default draw is the next unrecorded one. The population is the cards marked `eligible` that are not decided one by one (no yes or no stands on them: the local screen's sign-off plan counts such a card as settled, not eligible; a can't tell leaves a card in, and so does Later, which the local plan does not read); after a preview sign-off, the cards it signed; with none of either, the cards marked `would_be`, on the same rule. Preview and local compute it alike, so the return reproduces the draw and the signed cards.

## Mutations

Every mutation takes `expectedUserKey` (the panel's `call` adds it) and passes `requireDecider`: the caller is an active reviewer or lead, the account the page was opened under, and, for a WorkOS sign-in, one through the reviewers' organisation. Every write refuses a batch whose `review_location` is `local`, an incomplete import, and a card hash or digest that differs from the stored card. A refused write throws an Error whose message is the reason to show.

- `batchReview:decide` {batch_id, candidate_ref, card_hash, preview_card_digest, disposition, note, checks_ticked, name_edit?, location_edit?, replaces?, client_key} → {entry_hash, seq, duplicate: boolean}. Idempotent on (batch_id, client_key): the same call returns the first entry with `duplicate: true`; a different call under the same key is refused. Evidence (a note of 8 characters or more) is required for every `disagreed` and `not_considered` and for an `agreed` on a card with `needs_evidence_on_yes`. A card with a standing disposition needs `replaces` naming it. `checks_ticked` must be ids from the card's `guides.how`. A name or location correction goes with a yes only. `location_edit` needs evidence of 8 characters or more whatever the card, as the return requires, and is refused on a card whose coordinates are withheld. A decision ends a park with Later: it clears the card's `later` and takes it off `counts.later` (no `later_undone` entry is written; the disposition is the record).
- `batchReview:later` {batch_id, candidate_ref, card_hash, preview_card_digest, note?, undo?, client_key} → {entry_hash, seq, duplicate}.
- `batchReview:holdBatch` {batch_id, reason, undo?, client_key} → {entry_hash, seq, duplicate}. A reason is required to hold.
- `batchReview:signOff` {batch_id, draw, n?, sample_results: [{candidate_ref, wrong, note?}], client_key} → {entry_hash, seq, duplicate, signed_count, wrong_refs} (`signed_count`, and `wrong_refs`: the sample's cards marked wrong and so not signed; a repeat under the same key answers the same). Option two, with the project's rule for small samples: a sample of 20 or more allows two wrong, a smaller sample of n allows floor(n / 10). The results must cover exactly the draw's cards; refused with more wrong than the sample allows, with a standing hold, and for a batch whose policy has `group_signoff_allowed` false or whose licence status is `needs_review`. Records the `sample_draw` entry first when it is not yet recorded.

## The allow-list

`POW_BATCH_REVIEW_ALLOW` on the deployment names the batches the backend accepts: batch ids separated by commas or new lines (a batch id may hold a space). Unset or empty, it accepts none. Every import, read and write refuses a batch not on it, and `listBatches` leaves it out. An entry ending in `*` is honoured only on a loopback backend, so the kit can accept its synthetic prefixes (`syn-*,kit-*,fx-*`, set by `tools/portal-kit/run.mjs`); on the preview only exact batch ids count. `tools/portal-kit/preview/deploy.mjs` sets the list from the lead's environment, on standard input. No source id is written in this repository: the leak guard's excluded sources come from `POW_BATCH_REVIEW_DENY` at run time, beside a synthetic sentinel the tests use.

## Internal functions (run by the deploy tools, never from a page)

- `batchReview:importBatch` {batch: {batch_id, source_id, label, manifest_hash, screen_code, card_count, licence, review_location, prior_draws, import_digest, policy}, cards: [{candidate_ref, seq, card_hash, preview_card_digest, card, group, flags, holds, needs_evidence_on_yes, release_on_yes, sample, policy}], final: boolean} → {inserted, unchanged, complete}. At most 100 cards a call. Refuses any deployment but the preview and the loopback kit backend (read from the deployment's own URL), and refuses any batch not on the deployment's allow-list. A changed policy under a stored batch or card is refused like a changed card. Re-importing the same batch is a no-op; a card already stored with a different hash or digest is refused. The `final` call checks the card count and `import_digest` and opens the batch.
- `batchReview:switchToPreview` {batch_id, expected_import_digest} → {batch_id, before, after} (each {review_location, import_digest, entry_count, head_hash, signoff, hold}). Moves a batch imported with `review_location` `local` to `preview`, so it can be decided on the preview. Preview and kit only, allow-listed batches only. Refused unless the batch is imported in full, `expected_import_digest` equals its stored import digest, it has no entry, sign-off or hold, and it is still local. It changes nothing but `review_location`; there is no switch back. A re-import naming `local` is then refused as a changed batch. Order of the hand-off: stop any local screen on the batch, move the private claim to `preview` by hand, then run the switch; in that order neither screen accepts a decision until the switch lands.
- `batchReview:exportEntries` {batch_id, after_hash?, limit? (≤ 500)} → {batch, entries (in chain order after `after_hash`), head_hash, chain (as `verifyChain`)}. Preview and kit only.

## Sign-in on the preview

On a branch alias host (one label under `places-of-worship.pages.dev`) the sign-in page reads `GET https://bold-fly-61.convex.site/preview/config` → {workos_client_id|null, passphrase: boolean}. The client id is given only while the deployment sets `POW_AUTH_WORKOS=1`. WorkOS sign-in uses PKCE (S256) with no client secret: `/apps/global/sign-in.html` sends the browser to WorkOS's authorize address with `redirect_uri` `<alias origin>/apps/global/callback.html`; the callback checks the state, exchanges the code with the verifier and saves {token, refresh_token, provider: "workos", client_id, saved_at} under `powConvexAuth:preview:v1`, the key the panel reads. Before each call the panel renews a session whose access token is within 60 seconds of expiry (`apps/global/panel/workos-renew.js`, one renewal at a time). An expired session is renewed on the sign-in page without asking again, so the panel's "Sign in again" link returns at once; `sign-in.html?sign_out=1` clears the session and ends it at WorkOS. The passphrase stand-in stays until the lead sets `PREVIEW_PASSPHRASE_OFF=1` on the deployment; the token route then answers 403 and the page hides it. While it is on it shows beside WorkOS, so the lead can fall back to it. If the config route does not answer, the page says so and offers neither. None of this runs on any other host.

## What the return tool relies on

The preview stores `card_hash`, `screen_code` and `manifest_hash` exactly as imported. Each disposition echoes the card's `preview_card_digest`. The return writes the import-time `screen_code`, rebuilds `as_shown` privately, and records the public surface separately as `surface: {name: "preview", commit}`.
