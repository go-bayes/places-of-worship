# UI Style Guide

This guide records the visible language of the current task-map interface. It
is not a complete design system. Its purpose is to keep the New Zealand pilot,
current Vanuatu workbench, and later public task surfaces from drifting into
different visual or wording conventions.

The live reference today is `apps/regions/nz/verification.html` and
`apps/regions/nz/js/verification-map.js`.

Approved by Joseph B on 2026-09-21 ("approve the style guide"), with dark as
the one theme and the token values in the Theme table as they stand. A change
to a ruled meaning, a value or a wording rule after this date is a new ruling
and is dated in place.

## Product Wording

- Use `Add / Revise` for the one intake control on the contributor portal
  (ruled 2026-09-20: "ADD/REVISE the only button on the phone"; it
  supersedes `＋ Add a missing place`, ruled 2026-08-29). One label serves
  every country. With a dot selected on the map the button revises that
  place; otherwise it drops a pin. The one-line hint under it says which
  ("Revises St Mary's." or "Drops a pin for a new place. Hold on the map
  (double-click on a computer) to add one there; tap a dot to revise
  it."). The map carries the same two intents as gestures (ruled
  2026-09-22: "hit a dot on the map and press, you automatically get
  edit; press longer on the map, you automatically get add; double click
  on desktop"): signed in, a tap on a recorded dot opens the revise entry
  on that record with no popup between (the popup remains signed out,
  with a pin armed, and where the rapid lane cannot take the record); a
  held touch on the map, a double click or a right click on a computer,
  opens the add entry with the pin already on that spot, and on a dot the
  press belongs to the dot. The double click no longer zooms; the buttons,
  the wheel and the pinch do. While an entry is open the same button reads
  `Cancel` in the danger outline and is the way out on every screen, since
  a phone has no Escape key; the copy never says "Esc". Treat
  `Nominate missing PoW` and `Add a missing place` as legacy labels where
  they survive in code or older documents.
- Use `Take photo or add files` for the one file control, in front of the
  hidden native input (a phone then offers its camera); the chosen count
  reads beside it. Never show a bare `Choose Files` input.
- Use `Quick photo` for the camera-first shortcut under `Add / Revise`
  (ruled 2026-09-22: "a quick photo entry button, where a user snaps a
  shot of a possible PoW for further review"). It is the third button of
  the same size, outlined, shown only signed in, in `Add / Revise`, with
  attachment storage wired and no entry open. Its card is headed `Quick
  photo`; `Send for review` is its one filled button, `Drop the pin
  instead` appears only when no position was found, and `Cancel` sits
  beside them. Its two text fields are `Place name, if you know it` and
  `Note for the reviewer`, never one field for both: a name is identity
  data and a note is commentary. A recorded place near the fix is named
  on the card before the first send goes through. The entry it sends is a flagged partial entry, so the
  review queue shows it as `Note to resolve`, never as a complete
  observation.
  The button is filled in the entry teal (`--entry`), the one filled
  button besides `Add / Revise` in the sidebar (ruled 2026-09-23: "make
  the QUICK PHOTO tab easy to see"); it borrows no state colour.
- Entry follows the pin (ruled 2026-09-23). The page names the country
  the contributor landed on; the entry's country is the pin's. When they
  differ the entry carries one note, never a block: "This pin is in
  New Zealand; this page opened for Sweden. The entry is recorded as
  New Zealand.", and the header reads "religionmap.org · Sweden · entry
  in New Zealand" while the entry is open. A neighbour's dot reads "In
  Norway: revising it here records it as Norway." and revises in place.
  Never send the contributor to another portal to record a place.
- Use `Save draft` when the RA is still gathering evidence.
- Use `Submit for review` when the RA wants JB or a reviewer to inspect the
  evidence.
- Use `Revise submission` only after a submitted case needs correction or new
  evidence. Revisions must create a new evidence version instead of silently
  rewriting the submitted one.
- Use `No building present` when imagery or another source indicates the mapped
  building is gone or no building is visible at that location. Store this as
  `existence_status = absent` and `worship_use_status = not_worship` for
  export.
- Use `accepted for export`, not `accepted into the master`, until `pow`
  validation, diff, replay, and rebuild have happened.
- Use `not assessed` when no one checked a target year.
- Use `uncertain` when a source was checked but does not settle the question.
- Definition 0.1.7 relabel (2026-12-02): the yearly
  statuses read `In use`, `Not in use`, `Uncertain`, `Unknown` and
  `Not assessed`, in the pills, the status filter, the legend and the hand
  grid. The existence-status select keeps existence words (`Exists`, `No
  longer exists`, `Uncertain`), since it records whether the place
  physically exists, not its worship use. The stored values do not change:
  `present` reads in use and `absent` not in use, as published in
  `schemas/README.md`. `Unknown` is new: no source covers the year. Each
  label comes from `apps/regions/nz/js/status-vocabulary.js`, never from
  a string typed in a screen. The legend shows the glosses at all times:
  uncertain, "the evidence leaves open whether worship took place";
  unknown, "no source covers this year"; not assessed, "not yet
  reviewed". Each status also carries a glyph as its non-colour cue
  (`●` in use, `✕` not in use, `◐` uncertain, `?` unknown, `○` not
  assessed, as the map's hollow marker is), drawn `aria-hidden` beside
  the label. Both portals read the glyphs from one table in
  `status-vocabulary.js`. In the review portal an uncertain pill is
  indigo, the uncertain tag's colour; amber stays for awaiting review.
- The period card (2026-12-02) opens with `What is this card?` (`A period
  of worship`, `One dated record of worship`, `The site was used only for
  other purposes`, `The source says nothing either way about worship`) and
  hides the fields that do not apply. A card that records other use or a
  silent source asks no worship question: its dates read `From` and `To`,
  it asks for no start or end basis or end reason, and its legend names
  its kind (`Other use 2`, `Record 3`). Trying another kind and coming
  back restores what the contributor typed. A worship card asks `What does the
  source show?` as four checkboxes and, for a multi-year period, the
  coverage question with no default. Frequency reads `How often?`, from
  `Weekly or more often` to `Not stated`; `Uncertain` is no longer offered
  and shows only on a card that already carries it. The end reasons read
  `Worship stopped` and `Moved to a different property`; "(a new place)"
  and "parcel" are retired, since a destination may already be a place of
  worship and a building may move within a precinct, compound or customary
  holding.
- `Add another community here` (2026-12-02) asks first: "Does one body
  schedule the worship and appoint or authorise the leaders for this
  community and those already here, in the same precinct?" `Yes` adds the
  community to this place and requires the organising body; `Not sure`
  adds it flagged for review, and the record cannot be accepted until a
  reviewer settles whether it is one place or two; `No` offers `Add a new place here instead`, which drops a pin at
  the same point and tells the reviewer the two places may share a
  precinct.
- Confidence offers `High`, `Moderate` and `Low` with their criteria
  beside the select; `High` asks for the second source. The periods'
  confidence is chosen for them and is never taken from the evidence
  record's numeric assessment. The change class reads `A change in the
  world: worship began, worship stopped, or another use began`, `A
  correction to the map record` or `Not sure`; the copy never says the
  portal records a place as closed.

## Layout

The map interface has two primary regions:

- `.sidebar`: instructions, sign-in, filters, task list, session or assignment
  state, and task detail.
- `#map`: the map and spatial task markers.

The contributor portal (assignment mode) gates its sidebar behind sign-in
(ruled 2026-08-29). Signed out, the header and the sign-in card float over
the map as one panel at the top left, and the map fills the screen for
read-only browsing (ruled 2026-09-19: "float it"); the zoom and locate
buttons step aside to the panel's right; the panel drags by the grip in
its header and the device remembers the spot. On a phone (700 px and
under) the card is a strip above the map instead, so nothing covers the
map's own controls: the header is one 56 px bar (the name and the surface
beside `Exit` and `Guide`), and the card is one row, the Google button
beside `Contact to join`, with the account help and the signed-out dot on
the row under it (2026-11-03). The Google button takes a fixed width in
pixels, so on a phone the portal measures its cell (200 px at least) when
the card renders. After sign-in the sidebar returns with the work. The
marker legend is a grid (JB ruling, 2026-11-03, UI item 8): fill rows
(`In use`, `Not in use`, `Uncertain`, `Unknown`, `Not assessed`, the
target-year status, relabelled for definition 0.1.7 on 2026-12-02 with
the glosses under the grid)
against ring columns (`open case`, `validated`, `validated absent`,
`disputed`), each cell a marker drawn with the map's own
`.verification-marker` classes, then `in review`, `your nomination` and
the unreviewed-place dot as single marks, then the points toggle. Without
target years the grid keeps one `any place` row in neutral slate. The sign-in card
carries the Google button, a `Contact to join` button and the folded `Wrong
account showing?` help, nothing else (ruled 2026-09-19: fewer words); the
header carries only the title and the `Exit` and `Guide` buttons, at body
size on a 44 px target, with no batch line (ruled 2026-09-20: words to cut);
the title is the product name and the country, `religionmap.org · New
Zealand`, with the surface, `Contributor portal`, as a muted line under it
(JB, 2026-11-03: the public product name is `religionmap.org`, lower case,
with the `.org`, on every tab and header); the batch never names the page;
the invited address shows only when the link carries it. After sign-in the
portal lands in `Add / Revise` on every screen, with the task list, filters
and counts absent (ruled 2026-09-20: the task list is specialist assignment
work, most of which goes to agents or through the review portal).
`Add / Revise`, `Cancel` and `Assigned tasks` share one size (56 px, `--fs-lg`);
`Assigned tasks` appears under the control only while the batch holds work
for the contributor (tasks open to them or work of theirs in progress) and
opens that sheet, whose bar offers `← Add / Revise`; the choice persists for
the tab (`sessionStorage`), so a reload lands where the contributor was. The
chooser no longer renders. The pin card heads with `Add a place` (or
`Revise …`) at `--fs-xl` and three full-width options: `Drop pin at my
location`, `Drop pin on map`, `Search and drop` (which folds open the
address search and the coordinate boxes); a pin already down reads `Move
pin`. Typed coordinates apply on change and the pin drags on the map, so
there is no move button. Once the pin is down the confirm card carries one
outlined link, `Check Street View at the pin` (`.pin-check-link`, 44 px),
which opens Google Street View there in a new tab (JB, 2026-09-21). A held touch on the pin (a held mouse button or a right click on a computer) opens the pin's own menu (JB, 2026-09-22: a pin dropped by accident must be easy to remove, and the card's `Cancel placement` can sit below the fold on a tall entry pane): before the location is confirmed, `Remove pin` lifts the pin and keeps the entry armed for another drop, and `Cancel placement` leaves the entry; once confirmed the menu offers `Discard this entry`, which asks first. The menu stays open until one of its buttons is pressed, the map is clicked after the release, or Escape is pressed (JB, 2026-09-24: the menu had closed on the mouse release before a button could be pressed): the release that ends a mouse hold is not a click on the map, the pin does not follow a button still held while the menu is open, and Escape closes the menu alone, so only a second Escape leaves the entry.
Choosing `I can only place an area`, or another radius, fits the whole
uncertainty circle into the map, once, so the distance reads on the map; a
drag or a zoom of the same area leaves the view alone. The `Flag for discussion` checkbox carries its
label alone; the field that opens takes the description. The Map data panel
offers one toggle, `Hide points` / `Show points` (ruled 2026-09-20: the
on/off select and the note about the target year were artefacts); today's
places show by default and the legend names them `place on today's map,
tap to revise`. The dots paint on canvas tiles, never as DOM paths (the
overview tiles of a phone's viewport at country scale carried 317,000
places across Europe, 7,500 of them in Sweden, and iOS Safari killed the
page on the first pinch, 2026-09-22); below zoom 8 only the portal's own
country's `ra-dots-<cc>-20260901` archive loads (a country with no archive
gets the grid-thinned `places-overview-v2-20260901-grid` overview, whose
dots name nothing and zoom the map in when tapped; the United States, whose
archive exceeds 10 MB, uses that overview below zoom 6 and the thinned
places tier at zooms 6 and 7), and from zoom 8 every place draws, a
neighbour's dot with its own portal named in the popup. The portals never
draw the public map's possible or former places.

Under the zoom buttons at the top left of the map are two icon buttons of
one shape (`.map-icon-control` in `apps/regions/_shared/theme.css`: 44 px,
the panel face, an 18 px line icon): the crosshair centres the map on the
contributor, and `Recentre` (four corner brackets around a dot; ruled
2026-10-01: "needs a recentre map button, as if you scroll off it won't
work") returns the view to the work after a pan or a zoom away. Its
destination, first match wins: the open entry's pin (zoom 17 or the
reader's own), the open task's point (zoom 16 or the reader's own) or its
uncertainty area when the location is approximate, the record being
revised with its pin lifted, the dot whose popup is open, else the
country's opening view. The accessible name stays `Recentre the map`; the
tooltip names the destination as the pointer or the focus arrives. The
review portal has the same button under the basemap pill at the top
right, since its short map's legend reaches the column under the zoom
buttons: the selected case, else the framed queue, else the country. One
shared module,
`apps/regions/nz/js/recentre-control.js`, draws the button and moves the
map, and each page supplies the resolver that names the target.

The map offers `Streets` (OSM standard tiles), `Hybrid` (MapTiler imagery
with street and place labels), and `Satellite` (bare MapTiler imagery)
basemaps through a small pill control. The map lands on `Hybrid` wherever
imagery is configured (ruled 2026-09-19) and returns there when an activity
ends; pin placement lifts a streets map to hybrid so the pin can be guided
onto the actual building without losing street-name orientation; a manual
toggle choice wins for the rest of the session. A key MapTiler refuses (an
origin it does not allow, or an exhausted plan) drops both portals to the
OpenStreetMap tiles under the dark filter, the same map as without a key,
and retires the imagery buttons for the session (2026-10-01); the dark
Streets raster is MapTiler's too and is refused with the imagery. The map data panel (the
unreviewed-places switch and the marker legend) keeps its drag grip and
folds to its `Map data` bar; both the spot and the fold are remembered on
the device. Until the contributor chooses, a phone (700 px and under) opens
it folded (2026-11-03), since the open panel sits under the attribution and
half hides its own toggle. Opened on a phone, the panel shows the legend
grid as on a computer, its column headings wrapping inside a 375 px screen
(UI item 8); before the fold, phone widths hid the legend entirely.
The review portal's map carries the same panel (2026-11-03):
it opens folded, the body opens upward above the bar, and the bar holds the
grip, the fold, a small count pill (`12 in this queue`, with `· unreviewed
shown` while the places are on) and the unreviewed-places switch as an
outline button (`Show unreviewed` / `Hide unreviewed`, its pressed state
by `aria-pressed`); its styles are `apps/regions/_shared/map-data-panel.css`
and its script `apps/regions/nz/js/review-map-data.js`, and the RA portal
moves onto them in a later change. The imagery options hide when no MapTiler key is configured, and
the portal falls back to streets (disabling the imagery buttons) when the
key is refused or exhausted.

Assigned-task work and pure entry are separate activities (ruled
2026-08-31): the assignment sheet lists only the batch's tasks, with My work
beneath it; the contributor's own nominations open from `Revise a past
submission` on the Add places card into a teal `My past submissions` list
below the card (ruled 2026-09-04: the selected work holds the sidebar; past
work is a card button away, never a list at the top). Nominations always stay on the map — as dashed teal rings while
healthy, keeping their validation-state ring once disputed or validated —
so the duplicate check and the route back to them survive the separation.

The split between sidebar and map is the user's (ruled 2026-09-19: the map's size should be adjustable, and a portrait monitor must work). Side by side, the bar between the panes drags the sidebar width from 320 px to six tenths of the window; a double click returns it to 420 px, Left and Right arrows step it, Home resets it, and the device remembers the width. On a narrow screen or any portrait screen the panes stack: the same bar drags the split to one of three positions (mostly map, half, mostly entry), a `⇅ Swap` button on the bar puts the other pane on top, and the device remembers both. The stacked layout keeps two-column forms on a portrait monitor; only a phone width (700 px and under) collapses them. The map legend stays in the folding map data panel at every width. The review portal carries the same idiom (JB, 2026-09-21): side by side, the bar between the queue and the detail drags the queue width from 320 px to six tenths of the window (default 390 px), and the bar under the map drags the map's height from 200 px to nine tenths of the window on every screen, phone included (default 440 px, 300 px on a phone). Arrows step, Home and a double click reset, and the device remembers both. Stacked, the page scrolls, so the column bar is hidden and only the map bar remains. Each bar also carries three named positions (R-U7, applied 2026-09-21: "a drag bar alone is easy to miss"): on the RA portal `More map`, `Even`, `More form`, which stacked are the three detents and side by side are the narrowest sidebar, half the window and the widest sidebar; on the review portal `More queue`, `Even`, `More detail` on the column bar and `More map`, `Even`, `More cards` on the map bar. The position in force is pressed; a dragged position between presets presses none; a preset is remembered like a drag. On a phone width the grip keeps its handle and drops its words, since the presets carry them. On the review portal side by side, the words move off the bars (JB ruling, 2026-11-03, UI item 6): both sets sit in a toolbar above the columns as segmented buttons, `Queue width` and `Map height`, the one in force pressed (`aria-pressed`), and both bars are plain grips; stacked, the toolbar hides and the map bar keeps its own set, as above.

The review portal's first view (2026-11-03, UI item 6): a one-line header with the product name `religionmap.org`, `Review · <country>`, one sentence and `Guide` as a 44 px outline control; signed in, the transport dot, the account and `Sign out` move into the header and the sign-in card hides. The queue is the first panel, its rollup pill beside the `Queue` heading, and each row leads with its state pill. `Review boundary` follows the queue, open on a reviewer's first visit and closed after (R-D3), with a summary line that says what it holds.

Keep the sidebar dense but readable. This is a workbench, not a landing page.
Avoid hero copy, decorative cards, and explanatory blocks that push the task
list below the fold.

On mobile assignment mode, sign-in and task instructions should appear before
the map. The RA should not have to discover the sign-in panel below the first
viewport.

## Colour Meanings

Do not reuse these colours for unrelated meanings.

| Meaning | Current class | Current colours (the dark set; light values in the Theme table) |
| --- | --- | --- |
| Primary action, focus, links, and the validated ring | `button.primary`, `.workflow-step.active`, links, focus outlines | the one blue `--action` `#7fb3e6`, hover `#93c1ec`, soft `#1b3550` (PR-H3: headings are ink, not blue) |
| Present target-year state (reads `In use` since 2026-12-02) | `.status-present`, `.workflow-step.done` | green, `--present` `#6fcf97` on `--present-soft` `#163a26` |
| Absent target-year state (reads `Not in use` since 2026-12-02) | `.status-absent` | neutral grey, `--absent` `#b8c2d0` on `--absent-soft` `#2c3a48` |
| Caution or act now, in text | `.pill.amber`, `.skip-form button.skip-confirm`, `.state-pill.tone-act` | the one amber pair `--caution` `#f2c14e` on `--caution-soft` `#3f3110`, `--caution-strong` `#e0a800` for borders (PR-H3, 2026-09-04). Since 2026-11-03 the amber no longer marks the map: see the next two rows |
| Uncertain target-year status on the map — the marker fill only, never a pill | `statusColor()` in `js/verification-map.js`, `.legend-mark.legend-fill-uncertain` | indigo `--marker-uncertain` `#6366f1` (JB ruling, 2026-11-03, UI item 8 (a): "go with (a) plus (b)"). The `.status-uncertain` tag follows in indigo text, `--uncertain` `#a5b4fc` on `--uncertain-soft` `#262a52` (6.9:1; JB, 2026-11-03: "indigo for uncertain, keep act tags amber"), so the tag and the fill agree; the act tags (`Changes requested`, `Reopened`) keep the caution amber, which means the viewer must act |
| Disputed validation state on the map — the ring only | `.verification-marker.vm-disputed`, `.legend-dot.vm-disputed-swatch` on both portals (the review portal's `changes requested or reopened`) | red-violet `--marker-disputed` `#c8218e` (JB ruling, 2026-11-03, UI item 8 (b)), replacing `--caution-strong`, so the disputed ring no longer reads as the open-case amber |
| Not assessed | `.status-not-assessed`; the map marker is hollow white with a `--muted` border (PR-H3) | `--not-assessed` `#8fb8e0` on `--not-assessed-soft` `#1b3550` |
| Unknown target-year status (definition 0.1.7: no source covers the year) | `.status-unknown`; the map marker and legend cell are hatched (`.vm-status-unknown`, `.legend-fill-unknown`), never the not-in-use grey or the hollow not-assessed mark | earth brown, `--unknown` `#b3804d` on `--unknown-soft` `#2a2016` (proposed 2026-12-02, pending approval) |
| Warning or demo-only message | `.demo-warning` | amber warning |
| Disabled or unavailable state | `.disabled-panel`, `.backend-card.disabled` | light grey |
| Unreviewed place on the map (an open case an RA can revise) — marks only, never a status pill | `.legend-dot.context-dot-swatch`, `--marker-unvalidated`, the `vm-unvalidated` ring on task markers, `COLOUR` and `HALO` in `js/unvalidated-places.js` (shared by the RA and review portals) | amber disc `#f59e0b` with a white halo, on every basemap (JB ruling R-D1′, 2026-09-04 afternoon: every place of worship not yet reviewed wears amber, because every case is open, overriding the morning's slate R-D1). Every place no reviewer has confirmed is an open case and wears this amber, the only amber on the map since 2026-11-03: the uncertain fill and the disputed ring have their own marker tokens. |
| Pure data entry (nominations, walk-up records) — containers only, never the action button | `.portal-mode-bar.mode-add`, `.nominations-panel`, `.entry-badge`, `.task-row.entry-card`, `.pin-card-host`, `.verification-marker.vm-nomination` (the legend draws the same class), `.legend-dot.vm-nomination-swatch` on the review portal | teal, `--entry` `#5fd3c4` on `--entry-soft` `#123a36` (JB separation ruling, 2026-08-31) |

The two marker colours of 2026-11-03 were chosen against the whole marker palette, in CIEDE2000 colour difference (ΔE00) under normal vision and under simulated deuteranopia and protanopia (Machado, Oliveira and Fernandes 2009, full severity). The old pairs drew ΔE00 8.5 between `--caution-strong` and the open-case amber in normal vision and under 1.5 under either deficiency, so they were one colour to a colour-blind reader. The indigo fill now stands 63 to 69 from the open-case amber, at least 28 from the present and absent fills, and 17 to 28 from the red-violet ring; the red-violet ring stands 45 to 60 from the open-case amber and at least 20 from the validated blue. Under both deficiencies the indigo reads as a saturated blue and the open case as yellow, and the red-violet reads as grey (deuteranopia) or dark blue (protanopia), apart from the light blue and near-white rings. Indigo is close to the reserved `--stale` violet ring (ΔE00 17 under protanopia), which no marker can reach today.

If these colours change, update both the CSS and this table. Since PR-H3 (2026-09-04) the three surfaces share one token system, the block in section 3 of `docs/development/ui-design-audit-2026-09-03.md`: `verification.html` and `review.html` each declare it in their `:root` (`--bg`, `--panel`, `--panel-2`, `--ink`, `--muted`, `--line`, `--control-line`, `--action*`, `--danger*`, `--caution*`, `--present*`, `--absent*`, `--not-assessed*`, `--entry*`, `--marker-unvalidated`, `--font`, `--fs-*`, `--sp-*`, `--r-*`), and the public map shell scopes its dark variant under `.map-chrome` in `apps/shared/map-shell.css`. Change a meaning by changing its variable, then update this table. Type: base 16 px in the working tools, labels, meta and pills 15 px (`--fs-sm`, raised from 14 px under R-U6 on 2026-09-21), the small register 14 px (`--fs-xs`), chart labels 13 px, nothing under 13 px; labels 600, prose 400; the system font stack everywhere, declared once. Buttons: one filled primary per row, the outline as the secondary idiom, disabled controls keep readable text (grey face, muted ink, never opacity).

## Theme

Both portals share one token sheet, `apps/regions/_shared/theme.css`, and dark is the one theme, with no theme options (JB, 2026-09-21). This supersedes the three-state control of R-U2 (2026-09-19): there is no Auto, Light or Dark button, no stored choice, and no light set in the sheet; the light values stay in the table below as the record of what the pages carried. The meanings are ruled and the dark values are approved (JB, 2026-09-21); every later value change goes through this table as a dated ruling. `apps/regions/_shared/theme.js` runs in `<head>` before the stylesheets and marks `<html>` with `data-theme="dark"` and `data-theme-effective="dark"` before paint; `PowTheme.get()`, `effective()` and `set()` all answer `dark`, so callers keep their shape. The Streets basemap is MapTiler's `streets-v2-dark` raster where a key ships and the OpenStreetMap tiles under a CSS filter otherwise (`.streets-tiles-filtered`); Hybrid and Satellite are never darkened (R-U3: darkened imagery misreads buildings). Marker halos use `--marker-halo` (white on every surface), never `--panel`. Shadows and veils are tokens too (`--shade-*`, `--veil`, `--action-glow`, `--present-glow`); no `rgba()` literal remains in either page.

**Proposal, 2026-11-20, pending Joseph's ruling: the three-state control returns, with Dark the default.** The 2026-09-21 ruling above stands until Joseph rules on this proposal. The reason is practical: research assistants record places outdoors on phones, and a dark interface is hard to read in sunlight. The proposal changes nobody's screen unless they choose.

- The control offers `Dark`, `Light` and `Auto`; Auto follows the device's own setting. It is small and quiet, in the basemap switch's segmented idiom (the choice in force filled in `--action`), and no other colour, type or component is added.
- Placement: on the contributor portal it sits at the end of the header's `Exit` / `Guide` row, where R-U2 put it; on the review portal it sits in the header beside `Guide`. At 700 px and under neither header has room, so a second copy sits in the `Map data` panel on the map (first in the panel on the contributor portal, beside the bar on the review portal), and the header copy hides. One copy shows at any width, and both follow the same choice.
- `apps/regions/_shared/theme.js` reads the choice before the stylesheets load and marks `<html>` with `data-theme` (the choice) and `data-theme-effective` (`dark` or `light`) before paint, so nothing flashes. The device keeps the choice under a new key, `pow-theme-choice`, so a choice made on the day R-U2's control was live does not return. Blocked storage holds the choice in memory for the page's life. `theme.css` keeps the dark set on `:root` and carries the light set under `:root[data-theme-effective="light"]`. Making Auto the default is one line in `theme.js`: `DEFAULT_CHOICE = "auto"`.
- Basemap: in Light, Streets is the ordinary OpenStreetMap street map; in Dark it stays as now. Hybrid and Satellite never change in either theme (R-U3).
- Map marks keep their colours in both themes, since they sit on the basemap and the default basemap, Hybrid, never changes. Under the light set a mark (`.verification-marker`, `.legend-dot`) keeps the dark values of the tokens it draws in, and its edge and hollow centre take the new `--marker-edge` (`#17202a`, the dark panel colour, in both sets). One change is forced: on the light Streets map the pale rings fall under 3:1 against the land colour (OpenStreetMap's `#f2efe9`): the validated blue 1.9:1, the validated-absent ink ring 1.0:1, the nomination teal 1.6:1 and the open-case amber 1.9:1. So on the light Streets map and in the light legend each mark takes a solid 1 px outer edge in `--marker-edge` just outside its outermost ring, as on imagery it takes a white halo: a CSS `outline` set off by the ring's reach on the DOM markers, the dropped pin and the legend swatches, a ring outside the selection outline on the review portal's selected case, and on the canvas dots of unreviewed places a dark stroke drawn under the white halo, reaching 1.5 px beyond it (`js/unvalidated-places.js`). The other overlays (the position's accuracy circle, approximate-location areas, relocation lines) are left alone. The colours do not change; the dropped pin and the selected case's outline keep their dark red (`#f28b82`) in both themes.
- The light values for the tokens added since 2026-09-21 are in the table below. The retired light value of `--action` (`#1f618d`) was not used for the validated ring: under protanopia it stands only 3.3 in ΔE00 from the red-violet disputed ring, against 32.2 for the dark value the ring keeps.

| Token | Light (retired 2026-09-21; proposed for restoration 2026-11-20) | Dark (approved 2026-09-21) |
| --- | --- | --- |
| `--bg` | `#f4f6f8` | `#0f1620` |
| `--panel` | `#ffffff` | `#17202a` |
| `--panel-2` | `#f3f6f9` | `#1e2a36` |
| `--ink` | `#17202a` | `#e8edf3` |
| `--muted` | `#5b6776` | `#a7b3c2` |
| `--line` | `#cfd6df` | `#2c3a48` |
| `--control-line` | `#8a94a3` | `#5b6b7d` |
| `--action` | `#1f618d` | `#7fb3e6` |
| `--action-hover` | `#17527a` | `#93c1ec` |
| `--action-soft` | `#e8f1fb` | `#1b3550` |
| `--danger` | `#b42318` | `#f28b82` |
| `--danger-soft` | `#fee4e2` | `#4a1f1c` |
| `--caution` | `#6b4e00` | `#f2c14e` |
| `--caution-soft` | `#fff4dc` | `#3f3110` |
| `--caution-strong` | `#9a6700` | `#e0a800` |
| `--marker-uncertain` | `#6366f1` (proposed 2026-11-20, as dark) | `#6366f1` |
| `--marker-disputed` | `#c8218e` (proposed 2026-11-20, as dark) | `#c8218e` |
| `--uncertain` | `#4338ca` (proposed 2026-11-20) | `#a5b4fc` |
| `--uncertain-soft` | `#eef0ff` (proposed 2026-11-20) | `#262a52` |
| `--present` | `#145a32` | `#6fcf97` |
| `--present-soft` | `#dff3e6` | `#163a26` |
| `--absent` | `#374151` | `#b8c2d0` |
| `--absent-soft` | `#e5e7eb` | `#2c3a48` |
| `--not-assessed` | `#1f4e79` | `#8fb8e0` |
| `--not-assessed-soft` | `#e8f1fb` | `#1b3550` |
| `--entry` | `#0f766e` | `#5fd3c4` |
| `--entry-soft` | `#e6f4f1` | `#123a36` |
| `--stale` | `#7d3c98` | `#c69ae0` |
| `--unknown` | `#7a4f24` (proposed 2026-12-02) | `#b3804d` (proposed 2026-12-02, awaiting approval) |
| `--unknown-soft` | `#f6ede3` (proposed 2026-12-02) | `#2a2016` (proposed 2026-12-02, awaiting approval) |
| `--marker-unvalidated` | `#f59e0b` | `#f59e0b` |
| `--marker-halo` | `#ffffff` | `#ffffff` |
| `--marker-edge` | `#17202a` (added 2026-11-20, as dark) | `#17202a` (added 2026-11-20; the dark `--panel`) |
| `--shade-soft` | `rgba(15, 23, 42, 0.12)` | `rgba(0, 0, 0, 0.35)` |
| `--shade` | `rgba(15, 23, 42, 0.25)` | `rgba(0, 0, 0, 0.5)` |
| `--shade-deep` | `rgba(15, 23, 42, 0.35)` | `rgba(0, 0, 0, 0.6)` |
| `--shade-ink` | `rgba(0, 0, 0, 0.45)` | `rgba(0, 0, 0, 0.6)` |
| `--shade-ink-deep` | `rgba(0, 0, 0, 0.7)` | `rgba(0, 0, 0, 0.8)` |
| `--veil` | `rgba(255, 255, 255, 0.94)` | `rgba(23, 32, 42, 0.92)` |
| `--action-glow` | `rgba(31, 97, 141, 0.18)` | `rgba(127, 179, 230, 0.25)` |
| `--present-glow` | `rgba(22, 101, 52, 0.16)` | `rgba(111, 207, 151, 0.2)` |

Contrast (WCAG relative luminance) on the pairs the pages actually draw; the Dark column is the live one. Body text needs 4.5:1, large or bold text and control boundaries 3:1.

| Pair (foreground on surface) | Light | Dark |
| --- | --- | --- |
| `--ink` on `--panel` | 16.5:1 | 14.0:1 |
| `--muted` on `--panel` | 5.8:1 | 7.7:1 |
| `--muted` on `--panel-2` | 5.3:1 | 6.9:1 |
| `--action` on `--panel` | 6.7:1 | 7.4:1 |
| `--panel` on `--action` | 6.7:1 | 7.4:1 |
| `--danger` on `--panel` | 6.6:1 | 6.9:1 |
| `--caution` on `--panel` | 7.7:1 | 9.8:1 |
| `--panel` on `--caution-strong` | 4.9:1 | 7.7:1 |
| `--marker-uncertain` on `--marker-edge` (the fill inside the marker's border, which is `--marker-edge`, `#17202a`, in both themes) | 3.7:1 | 3.7:1 |
| `--uncertain` on `--uncertain-soft` (the uncertain tag) | 7.0:1 | 6.9:1 |
| `--marker-disputed` on `--panel` (the ring on the dark Streets map) | 5.2:1 on the light legend | 3.2:1 |
| `--marker-disputed` on `--marker-halo` (the ring between its halos) | 5.2:1 | 5.2:1 |
| `--present` on `--panel` | 8.3:1 | 8.7:1 |
| `--entry` on `--panel` | 5.5:1 | 9.1:1 |
| `--not-assessed` on `--panel` | 8.7:1 | 7.9:1 |
| `--absent` on `--panel` | 10.3:1 | 9.1:1 |
| `--unknown` on `--unknown-soft` (the unknown tag, proposed 2026-12-02) | 6.1:1 | 4.6:1 |
| `--unknown` on `--panel` and on `--marker-edge` (the unknown fill inside the marker's border) | 7.1:1 | 4.8:1 |
| `--ink` on `--bg` | 15.2:1 | 15.4:1 |
| `--marker-edge` on the light Streets land (`#f2efe9`), the marks' outer edge as specified (proposed 2026-11-20) | 14.3:1 | not drawn |
| The edge as rendered on the DOM markers (validated, validated absent, open case, disputed, in review, nomination) | 6.6:1 to 13.01:1 at 1x, 12.51:1 to 14.3:1 at 2x | not drawn |
| The dropped pin's edge as rendered, at 1x; at 2x | 6.8:1 to 12.2:1; 14.3:1 | not drawn |
| The places-tier dots' edge as rendered (from zoom 8 in New Zealand and from zoom 6 in Germany, Italy and the United States), median and tenth percentile, at 1x; at 2x | 14.0:1 to 14.3:1 and 7.6:1 to 9.6:1; 8.8:1 to 8.9:1 and 6.0:1 to 6.1:1 | not drawn |
| The overview dots' edge as rendered (below zoom 8 in New Zealand and below zoom 6 in Germany, Italy and the United States), median and tenth percentile, at 1x; at 2x | 14.3:1 and 11.3:1; 9.6:1 and 7.4:1 | not drawn |
| `--marker-edge` on the light legend (`--veil` over the map, near `#ffffff`) | 16.5:1 | not drawn |
| Rings and fills against `--marker-edge`, the weakest pairs: `--marker-disputed`, `--marker-uncertain`, the validated blue `#7fb3e6`, the open-case amber | 3.2:1, 3.7:1, 7.4:1, 7.7:1 | as Light |

The rendered figures were measured in Chromium against `#f2efe9`, with the basemap tiles hidden so that land is the only neighbour: DOM markers 13 and 14 px wide, at both whole-pixel positions and the fractional positions Leaflet gives markers on a desktop map, reading the strongest pixel of the outer edge along rays from each mark's centre (the four axes for a DOM mark, from the centre of every isolated disc for the dots); each range spans two independent measurements, except the overview dots, whose small discs one sampler could not isolate at 1x, so their 1x figures are the other measurement's and their 2x figures this one's. Every figure clears 3:1.

Marker separation, proposed 2026-11-20. The marker colours are the same in both themes, so the 2026-11-03 test applies unchanged; the table records it for the light set. CIEDE2000 colour difference (ΔE00) under normal vision and under simulated deuteranopia and protanopia (Machado, Oliveira and Fernandes 2009, full severity), for the pairs a reader must tell apart:

| Pair | Normal | Deuteranopia | Protanopia |
| --- | --- | --- | --- |
| `--marker-uncertain` fill / open-case amber | 62.6 | 69.1 | 64.3 |
| `--marker-disputed` ring / open-case amber | 58.9 | 44.7 | 58.6 |
| `--marker-disputed` ring / validated ring (`#7fb3e6`) | 48.1 | 20.3 | 32.2 |
| `--marker-uncertain` fill / `--marker-disputed` ring | 27.6 | 18.8 | 16.8 |
| validated ring / open-case amber | 47.1 | 52.3 | 49.5 |
| validated ring / validated-absent ring (`#e8edf3`) | 21.6 | 22.8 | 20.1 |
| nomination ring (`#5fd3c4`) / validated ring | 25.3 | 15.2 | 21.5 |
| `--marker-uncertain` fill / present fill (`#6fcf97`) | 52.5 | 48.8 | 52.5 |
| `--marker-uncertain` fill / absent fill (`#b8c2d0`) | 28.3 | 31.3 | 29.4 |
| Rejected: the retired light `--action` (`#1f618d`) as the validated ring / `--marker-disputed` ring | 43.5 | 15.7 | 3.3 |
| `--unknown` fill (`#b3804d`, proposed 2026-12-02) / open-case amber | 16.7 | 16.6 | 15.6 |
| `--unknown` fill / present fill | 39.3 | 15.5 | 19.3 |
| `--unknown` fill / absent fill | 32.1 | 32.5 | 33.4 |
| `--unknown` fill / `--marker-uncertain` fill | 49.1 | 55.7 | 52.4 |
| `--unknown` fill / `--marker-disputed` ring | 43.6 | 32.6 | 44.9 |
| `--unknown` fill / nomination ring | 41.2 | 29.7 | 26.7 |

The unknown pair (proposed 2026-12-02, awaiting approval) was chosen by the same test, searching hue, saturation and lightness for the fill with the largest smallest ΔE00 to every marker colour, the validated and validated-absent rings, the halo and the panel, among fills at 4.5:1 or more on the dark panel. The palette is crowded: the best fill found stands 15.5 from the present fill under deuteranopia, against 17 to 28 for the 2026-11-03 picks. Unknown therefore also wears a diagonal hatch of `--unknown` and `--unknown-soft` as its non-colour cue on the map and in the legend, and the glyph `?` on its pill.

### Possible or former places on the public map

One checkbox row in the public map's key, "Places not yet confirmed", on the global map and every country page, draws buildings OpenStreetMap maps as a church, mosque, temple, synagogue or chapel without the place-of-worship tag as hollow rings from zoom 8 (`apps/regions/_shared/region-map.js`, `POSSIBLE_*`), and, where the map may call a backend, the open cases (below). The row sits under the religion list and above the total: a native checkbox, the label, and a muted qualifier under it, "not counted", which reads "appear when you zoom in" while the switch is on below zoom 8. Under it the legend keeps the two kinds apart, one row each with its swatch: "Possible or former" (the ring) and "Nominated, not yet checked" (the open-case mark), the second row shown only where open cases can load. The switch is off by default and remembered on this device (`pow:unconfirmed-places:v1`); it is carried in no link. (Until December 2026 the row was "Possible or former places", unchecked on every load.) The rings draw only beside the 1 September 2026 snapshot dots, in the "Points: all" mode: not with the points off, and not in "Points: period", which shows only places dated evidence puts in the census year. The legend and the switch are one row, so the key needs no separate legend entry. The ring is two strokes and no fill: a white inner ring (`#ffffff`, 1.25 px) inside a slate outer ring (`#334155`, 1.5 px, the dated layer's later-foundation slate). It carries no religion colour, because most of these buildings have no religion tag and colour would make them read as counted places; the shape carries the meaning, so nothing depends on colour. Its outer edge stays inside a place dot's at every zoom, and it draws beneath the dots. A counted dot within 12 px of a click or tap takes priority over a ring. Dated places and Pulotu culture symbols take priority when hit directly. A ring's hover label stands 10 px clear of the ring and hides while the ring's popup is open. The popup offers Street View and Open OSM. A counted-place click clears the ring’s hover label. Hiding rings closes their popups and clears their hover labels and cursor. The same cleanup applies below zoom 8 and to rings excluded by a religion filter. The portals never draw these rings.

The two strokes divide the work: the slate ring holds 3:1 against any background of relative luminance 0.254 or more, and the white ring against any of 0.30 or less, so one of them holds 3:1 against every basemap colour. Measured on 2026-11-23 against the basemap pixels 2.5 to 5 px outside 13 rings at desktop width (Rome at zoom 14.5, Wellington at 13.5 and the outskirts of Munich at 12.5, census layer off), with the design colours:

| Basemap | Background luminance | Slate ring | White ring | Better of the two, lowest | Place-dot edge `#0b0c10`, lowest |
| --- | --- | --- | --- | --- | --- |
| Backdrop (the default) | 0.16 to 0.98 | 2.1 to 10.2:1 | 1.0 to 5.0:1 | 3.6:1 (median 8.3:1) | 4.0:1 |
| Streets | 0.66 to 0.90 | 7.0 to 9.3:1 | 1.1 to 1.5:1 | 7.0:1 | 13.2:1 |
| Satellite | 0.05 to 0.20 | 1.0 to 2.5:1 | 4.2 to 10.7:1 | 4.2:1 (median 6.2:1) | 1.8:1 (median 3.2:1) |
| OpenStreetMap | 0.53 to 0.95 | 5.8 to 9.9:1 | 1.0 to 1.8:1 | 5.8:1 | 10.9:1 |
| Dataviz | 0.77 to 0.96 | 8.1 to 9.9:1 | 1.0 to 1.3:1 | 8.1:1 | 15.2:1 |

The public map has no Hybrid basemap; Satellite is its imagery case. Read from the rendered pixels instead, where the strokes are antialiased, the better stroke reached a median of 5.2:1 on Satellite at a device pixel ratio of 1 but fell to 1.4:1 at one ring, where the antialiased white stroke blended into the imagery; at a ratio of 2 (phones, two rings a basemap) the lowest rendered figure was 4.6:1.

### Open cases on the public map

An open case is a place someone has put forward that no reviewer has checked: a lead from a source the project read, or a nomination from a signed-in contributor. Open cases draw under the key's "Places not yet confirmed" switch, never count in any total, and load only after the map's first idle, only while the switch is on, and only where the development switch lets a backend through (`powPanelOn`); religionmap.org loads nothing and calls no backend (`apps/regions/_shared/open-cases.js`; the backend contract is `docs/development/open-cases.md`). The map reads one unauthenticated query and keeps only the contract's public keys.

Placement follows `location_precision`, and nothing is drawn finer than it:

- `exact` and `reviewer_placed`: a point mark. Its centre is the panel colour (`#17202a`; white in the light theme), ringed in the tradition's colour, inside the open-case edge: grey-violet dashes (`#8888b0`, `OPEN_CASE_EDGE` in `apps/regions/_shared/open-cases.js`) over a dark stroke (`#17202a`). The edge was amber; amber stood only 2.7 to 4.5 (ΔE00) from the Hindu orange and reached 2.15:1 on the light legend, so on the public map's open-case mark it was replaced by a colour that stands at least 12.7 from every tradition's colour, the accepted dot's rings and the former ring under normal vision, deuteranopia and protanopia, and reaches 3.4:1 on the light legend surface and 4.9:1 on the dark one (`node scripts/check_open_case_marks.mjs`). The portals' amber for an open case an RA can revise is unchanged. A filled tradition dot is a counted place; a hollow ringed mark with a dashed edge is an open case; a slate and white ring with no colour is a possible or former building. Shape and dash carry the difference, so nothing depends on colour alone.
- `area`: never a pin. One area mark per published area: a faint amber fill with the dashed edge at the case's radius, and at its centre a badge with the count of cases in it (`9+` above nine). The badge opens a list ("2 places somewhere in Te Aro"), and each row opens its card. The centre is published no finer than the radius allows, as for approximate places.
- `street`: a hollow pin with the dashed edge at the street's centre, from data the project already holds; opening its card draws its uncertainty circle, and closing the card clears it. No address is looked up.

A counted place within 12 px of a press keeps its priority over an open-case mark. The marks draw beneath the place dots.

The card opens with the status line "Nominated, not yet checked" (amber, with the dashed swatch) above the name, then Tradition and Where in the facts list ("At the mark", "Placed by a reviewer from the evidence", "On a street in Thorndon (within about 250 m)", "Somewhere in Taupō (within about 4 km)"). "Why it is still open" lists each reason in plain words with "What would settle it:" under it; a code is never shown. A credit line follows ("From a source the project read, 8 December 2026." or "Nominated by a contributor, …"; a contributor is named only when the backend supplies a label), then "Not counted in the totals until a reviewer confirms it." A masked place reads "Name withheld". Three actions close the card:

- `Can you help?` (the card's one button): signed out, it offers sign-in and returns to the case; signed in, it opens the contribute panel's report form with the case attached (`data-open-case` on `#contribute-report`, and the `pow:open-case-help` event for the signed-in panel).
- `Ask us to change this place`: for a community, three choices, "Hide the name", "Show only a general area" and "Remove it from the map". A reviewer applies the request, and it then holds on every path.
- `Report this`: a reason from a short list, never free text. Signed in, the case leaves the map at once while a reviewer looks; signed out, the report queues.

On a phone the card's actions, choices and list rows take 44 px targets.

### Invitation to add a missing place

A page whose config marks its coverage as thin (`thinCoverage: true`) shows one line above the action bar, at the left: "Know a place of worship that isn't on the map? Nominate missing PoW", with a close button. "Nominate missing PoW" opens the contribute panel at the project's own route (the signed-in "Nominate missing PoW" where the panel has drawn it, else "Report a missing place"). The line waits for the first-visit card to go, folds the credits on a phone, keeps the right-hand column of round buttons clear at 375 px, and once dismissed stays dismissed on this device for that country (`pow-<country>-invite-add-dismissed`).

### The project's route before OpenStreetMap

Wherever the map offers a way to add or correct a place, the project's own route comes first and OpenStreetMap second. In the contribute panel the order is "Report a missing place", then "Send evidence to the project", then the OpenStreetMap editor route. A place card keeps "Correct this record" in view and "Edit in OSM" under More.

## Status Components

Use pill or badge components for short machine states:

- `.state-pill` with a `tone-*` class: the task's state for the current viewer, from `PowTaskPresentation.present()` (one per row, first in the row).
- `.status-pill`: target-year status, `In use`, `Not in use`, `Uncertain`,
  `Unknown` or `Not assessed` (definition 0.1.7, 2026-12-02), led by its
  glyph and carrying the status's gloss as its title.
- `.ra-initials`: RA initials or session count.
- `.confidence-panel .pill` (2026-10-01): the provisional tier of a recorded scorer judgment, `screened`, `review` or `escalate`, first in the pill row of the review portal's `Recorded confidence` panel, beside `AI-generated` and `Deterministic, uncalibrated`. Amber (`.pill.amber`) for `escalate` alone, the open-case colour; uncoloured (`.pill.grey`) otherwise; never green, because no tier accepts ([confidence standard](confidence-standard.md)). Each deterministic judgment also carries a `provisional` pill beside its categorical assessment. One muted line under the panel's pills says what the tier means; a further sentence explains scorer confidence once per panel. The numbers sit in a `.field-grid` beside their cut points, and no bar or percentage is drawn.

Do not put long explanations inside status pills. Pair a short pill with nearby
plain-language help text when the state needs explanation.

## Buttons

One convention on both portals (R-U6, applied 2026-09-21): an unclassed `button` is the outline, `.primary` is the one filled button in its row, and the review portal's `.secondary` survives only as a retired alias of the unclassed outline so older markup keeps its look. Use the hierarchy consistently:

- `.primary`, filled: the main action in the current step, such as save, submit, Record decision, Accept for export, Confirm.
- Unclassed, outline: a fallback or parallel action, such as spreadsheet copy, Refresh, Request changes, Claim for review.
- `.tertiary`: a small supporting action, such as sign out, a quick-fill chip, or an attachment view, at 40 px on both pages.
- Destructive or clearing actions use a danger style, not the primary colour. `Cancel` on the open entry is the primary control's own slot in the danger outline (`.primary-action.cancelling`), full width and 48 px, never a keyboard-only exit.

Targets (R-U6): every control on a first-time RA's path is at least 44 px tall (Search, the search results, Move pin, Refresh task list, Sign out, the Streets / Hybrid / Satellite toggle, the locate and recentre buttons, the decision menu, the review page's inputs, the derived-year buttons). Secondary inline controls sit at 40 px (`.tertiary`, `.link-button`, skip chips, the session and attachment rows, the points select, every disclosure summary, the legend grip and fold). A native `select` takes its 44 px (40 px for the points select) as an explicit `height`, because Safari ignores an author's padding and min-height on a select. The one exception the ruling allows: popup links stay at 36 px where the popup's own width would otherwise break (`.popup-link`, `.popup-report-issue`); the popup's primary revise entry is 44 px. The drag bars draw at 18 px wide (28 px tall when stacked) and take the pointer across 44 px through a pseudo-element, so the drawn bar and the hit area are two numbers. Focus rings are 3 px on both pages.

## Forms

Use dropdowns for controlled vocabulary:

- target-year status,
- confidence/probability,
- source type,
- lifecycle event type,
- review status,
- action type.

For rapid current observation, use one explicit four-choice control indexed to an exact observation date: worship use confirmed; place exists but worship use uncertain; place exists but worship use not present; or status undetermined. Never let the interface or server infer worship use from physical existence alone.

Use open text only for evidence notes, source titles, addresses, and other
source-specific details. Do not ask RAs to type controlled values such as
`present`, `uncertain`, or `not_assessed` into free-text fields.

Dates should use one of:

- `YYYY`,
- `YYYY-MM`,
- `YYYY-MM-DD`.

Unknown dates should be blank, with uncertainty explained in the evidence note. A bare year is an acceptable entry (Joseph, 2026-09-19).

## Review And Assignment States

One pure function decides how a task's state is shown (Joseph, 2026-09-19, after the T3 Code survey): `apps/regions/nz/js/task-presentation.js`, `PowTaskPresentation.present(task, { viewer })`, returns the label, the tone, the precedence and the next action for the RA portal, the review portal and any batch rollup. The status values stay the server contract in `convex/model.ts`; the presentation never changes a transition.

Colour is reserved for three meanings, and every other state is uncoloured:

| Tone | Meaning | Class | Colours |
| --- | --- | --- | --- |
| act | the viewer must do something now | `.state-pill.tone-act` | the amber triad (`--caution*`), the open-case colour |
| motion | the viewer's own work is in hand | `.state-pill.tone-motion` | the action blue (`--action`, `--action-soft`) |
| broken | refused, rejected, or failed | `.state-pill.tone-broken` | the danger pair (`--danger*`) |
| rest | nothing for this viewer to do now | `.state-pill.tone-rest` | muted ink on transparent, `--line` border |
| done | a terminal state | `.state-pill.tone-done` | as rest, dashed border and a check; `pi_accepted` and `exported` are absorbing, so a later stale read never moves a task back out of them |

Labels per viewer, in precedence order (highest first). The RA sees: Changes requested (act), Reopened (act), Revision draft saved / In progress / Draft saved (motion), Open (rest), Awaiting review / Note awaiting review (rest), Provisionally closed / Skipped (rest), Reviewed or the decision's own word, Rejected (broken), Duplicate, Deferred, Accepted by reviewer (done), Accepted, Exported (done). The reviewer sees: Needs review / Note to resolve (act), Provisionally closed (act), With the contributor / In hand (rest), Skipped (rest), Reviewed / Awaiting PI / Rejected / Duplicate / Deferred, Accepted, Exported (done). A rollup for a batch or a queue takes the most urgent tone and counts only the rows in that tone: "2 need your action", "3 in hand", "1 awaiting review", "All done", "Nothing here".

A task reopened from a decided status (reviewed, accepted, exported) wears a second pill beside its state, "Reopened after decision", in the act tone, with the earlier status and the reason in its title and, in the task detail and the review decision panel, as a line of text. The marker clears when the PI next accepts the task. Reopening a decided task asks for a reason in an inline field below the button ("Reopen with a reason", then "Reopen this place"), never a browser prompt; the field takes at least eight characters (JB, 2026-10-15).

The actionable state is the control: where `present()` returns an action, the pill is a `button.state-pill` that opens the task (RA list, My work). On the review portal the two primary outcomes, Accept for export and Request changes, stand as buttons; Duplicate, Defer, Reject and Exclude as system test sit behind one "More outcomes" disclosure. A stale-snapshot refusal, a snapshot that failed to load, or a refusal of unknown cause is a `.state-banner` that carries the reason and one control (Reload again, Retry); it never closes the case silently.

Transport is the other axis: whether the page can talk to the backend. It is shown as `.transport-dot` by the account name (Connected, Loading, Saving, Signed out, Offline, Connection problem) and never as a task pill.

Empty states are one line and at most one action, in `.state-empty`: "No tasks match your filters" with Clear filters; "Nothing in this queue" with Refresh; "Select a task from the queue" with none.

Assignment batches should appear as filters over one shared task list. The UI
should not imply that each workpack is a separate database or spreadsheet.
Confirmed by Joseph on 2026-09-19.

## CSS Maintenance Rules

- Prefer reusing existing classes before adding new ones.
- Add a class when it names a reusable component or state, not when it merely
  patches one local spacing issue.
- Keep task, review, and source-state names aligned with Convex and schema
  vocabulary.
- Avoid creating a second visual meaning for the same colour.
- Keep RA-facing text visible and practical. Avoid in-app explanations of the
  system architecture unless they affect the task the RA is doing.
- Test desktop and mobile after changing sidebar, sign-in, task-list, form, or
  map layout.

These rules were confirmed by Joseph on 2026-09-19.
