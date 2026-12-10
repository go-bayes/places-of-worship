# Design review: the country-aware broadcast pill (2026-07-16)

## Design decision record

On 2026-07-16 an independent design review examined a prototype that made the Switch Country pill country-aware. Over New Zealand the pill offered New Zealand, over Australia it offered Australia, and it tracked the user's movement; too far out it asked the user to zoom for country data; and a territory layer showed the potential destination so that a user could act without reading. The prototype housed this behaviour on the switcher pill itself: on country pages the pill offered the neighbour under the centre ("Australia →", emerald) with an emerald territory fill, and one tap navigated with the census view carried; on the global map the pill had three states (idle panel trigger, a "Zoom for Country Data" hint, and a broadcast that navigated with the camera). The review accepted the experience and rejected its housing. This record keeps the defects found, the decisions taken, and the two revisions that followed the project lead's field tests the same day.

## The central finding: keep the behaviour, move it off the switcher pill

One anchor that is sometimes a menu trigger, sometimes a navigation offer and sometimes an instruction loses its learned identity, leaves stale link and ARIA semantics (cmd-click on "Australia →" opened the hub; screen readers heard "has popup, collapsed" on a link that navigates), and locks the country panel away exactly where it is most needed. Two remedies were weighed: one pill split internally (a main zone that broadcasts and navigates, and a persistent caret zone that always opens the panel), or a stable switcher plus one separate contextual travel control that owns both directions. The first decision below adopted the second shape, built from the existing emerald handoff pill, which already had `aria-live`, max-width with ellipsis, and established emerald "go" semantics. The field test then reversed that choice in favour of the split pill.

## Defects that must be fixed in any shape

1. **Duplicated resolver already diverges.** The global copy of the resolution helpers picked a different country than the regional logic at 1,761 points on a 0.5° world grid (measured), because its `smallestAt` skipped the containment test. Extract one shared module (`apps/shared/region-resolve.js`: normalise, boxContains(margin), pointInRings, smallestContainingAt, resolveAt) used by both surfaces, with border, enclave, antimeridian, and multi-box tests.
2. **Enclaves glow brightest.** Flat rings rendered as independent polygons double-paint holes: Lesotho rendered at 0.26 opacity inside South Africa's 0.14 — the one territory that is *not* offered glowed most. Fix by nesting hole rings into their containers (MultiPolygon per region).
3. **Manifest cost on the global page.** 221 KB gzip on every global visit, re-validated with `no-cache`, where resolution needs a 3 KB boxes-only slice. Split the manifest: boxes at arm time, rings on first resolve.
4. **Layer order and colour honesty.** The fill painted above dots and labels, reversing the runtime's deliberate choropleth-below-points order, and tinted the census blues. Insert beneath symbol layers, add a 1 px emerald outline; on census pages prefer outline-only so the choropleth's values stay unmodified — the fill is for the global map, where no data layer competes.
5. **Link and ARIA contract.** While offering, the control's `href` must be the destination (fixes cmd-click, middle-click, copy-link, and no-JS in one move), `aria-haspopup`/`aria-expanded` must not claim a popup, the accessible name must name the destination, and changes announce politely.
6. **State machine seams.** Theme switches silently dropped the global fill (re-assert on styledata); programmatic camera nudges cleared tap-armed offers (gate clearing on real movement); tapping home should clear what tapping a neighbour armed; a stale-label race at arrival argues for capturing saved labels at arm time.
7. **Mobile discipline.** Long names ("Saint Vincent and the Grenadines →") need the handoff pill's max-width and ellipsis; the long/short label swap must survive; changed CSS needs its cache pin bumped.

## Copy

Long form "Continue into Australia →", short form "Australia →" (the existing label-swap pattern); hint "Zoom for Australia data", naming the resolved country, which is the cheapest gain in visible state. Countries without a data page stay idle — never hint where zooming yields nothing.

## Visible state and analytics

The request for more telemetry was read as richer *visible* state, and the prototype's set was close to complete: the named hint and the territory outline earn their place; pulses and on-map name labels are noise. Usage analytics is a separate question: only for a defined evaluation question, coarse first-party events, and never precise centres, coordinates, searches, or movement histories.

## Found sound

Broadcast/handoff exclusivity in every branch; the census-view carry (verified on Pulotu-default vu and timeline us: metric gate, nearest-wave clamp, never force-enables); per-moveend ray-cast cost (worst case ≈28.5k edge tests, under 1 ms — the bbox prefilter suffices); failure paths (manifest fetch failure leaves a fully functional panel trigger); script-order claim of the click (verified on all 102 pages, to be encoded properly by the extraction).

## Decisions (JB, 2026-07-16)

1. **Shape: the travel pill.** The switcher pill keeps its identity everywhere; the emerald handoff pill is the one contextual travel control, now with the tracking broadcast, the territory highlight, and a seat on the global map.
2. **Analytics: parked.** Visible-state telemetry only, pending a defined evaluation question.

## Implementation record (same day)

The travel-pill shape shipped with the review's fixes:

- One resolver (`apps/shared/region-resolve.js`) now serves both surfaces — normalise, containment with margin, ray cast, smallest-*containing*-box pick, and home-aware `resolveAt` — retiring the divergent global copy (defect 1). Ring nesting (`nestRings`/`regionFeature`) builds proper MultiPolygon topology at runtime with a per-region cache, so enclaves such as Lesotho and San Marino no longer double-paint (defect 2, fixed in the renderer rather than the generator; a generator-side fix remains open).
- The travel pill is an anchor whose `href` carries the real destination — country, camera, origin, and census view — so modified clicks, middle clicks, and copied links are honest (defect 5). It announces via its existing `aria-live`; the home offer drops the `href` and takes `role="button"`.
- Copy: "Continue into &lt;Country&gt; →" for offers, "Zoom for &lt;Country&gt; data" for the global hint, which on click delivers the promised zoom. Countries without a data page stay idle.
- The territory highlight sits beneath the place dots (anchored before the dot layers). Country pages draw outline only — no fill over the census choropleth (defect 4); the global map draws wash plus outline.
- State seams: tap-armed offers survive programmatic camera nudges and clear on a home/water tap or a real gesture; both surfaces re-assert the highlight after a theme switch; style-load races retry on styledata with cached geometry (defect 6).
- Cache pins bumped to `?v=20260716f` (defect 7).

Deferred, recorded as open work: the manifest split (boxes-only ~3 KB for arming, rings on demand; the global fetch meanwhile uses default HTTP caching instead of `no-cache`), generator-side ring nesting, and a "countries in view" affordance inside the switcher panel at low zoom.

## Field-test revision (JB, same day)

The project lead's field test rejected the travel-pill shape. The separate travel pill was not recognised as the control for country data, the uninvited emerald territory confused rather than helped, and the label "Switch Country" did not say what the control does. Two rules followed: a data control says "data", and the pill follows the user's movement rather than asking them to search 100 countries. The revision adopts the split pill after all, amended by those rules:

1. **One split pill, main zone tracking.** The bottom-bar pill's main zone follows the map — resting "Data Maps" (opens the search panel, as does the always-available caret zone), over a neighbour "&lt;Country&gt; Data →" in emerald, after a handoff "Back to &lt;Origin&gt; →", from open water "Back to &lt;Home&gt;". The separate travel pill is gone; the global map gets the same pill with a "Zoom for &lt;Country&gt; data" hint (click delivers the zoom) far out over data countries.
2. **The territory highlight is gesture-gated.** Panning only relabels the pill. The emerald outline (wash + outline on the global map) appears on the FIRST tap — of the pill's main zone or of the country's land — which arms the offer; the second tap navigates, census view carried. A user gesture disarms; programmatic camera nudges do not.

Every review fix carries over: the shared resolver, nested-hole topology, honest `href` per state, `aria-live` on the shell with per-state `aria-label`, ellipsised long names, styledata re-assertion, and the switcher-fallthrough ordering (the offer engine claims main-zone clicks only in non-resting states). A review verdict that conflicts with the owner's field testing yields to the field test.

## Second field-test revision (JB, same day)

A second field test simplified the pill further, and a further review of the interaction contract, correctness, mobile behaviour and adversarial use hardened the result:

1. **Two working states only.** The main zone is the census toggle over home ("● NZ Data" — one tap hides or restores the choropleth) and a one-tap travel offer over another data country ("Australia Data →" — navigates immediately). The green overlay and the two-tap arming are gone; the dot-versus-arrow and slate-versus-emerald grammar carries the difference through two independent channels.
2. **No sticky states.** Offers replace each other as the user moves; tracking covers returns; the reset button restores the initial state (camera, filters, census on, offers dropped — rendered immediately, not at the flight's end); the switcher panel pins a per-tab "← Back to &lt;country last departed&gt;" row, which recovers the origin without a sticky pill.
3. **Review fixes.** Keyboard operability for the href-less toggle anchor (tabindex + Enter/Space); the toggle's accessible name uses each country's `dataNoun` (twelve survey/register/attendance pages no longer claim "census"); in-flight census loads are shared as one promise and the latest toggle intent wins (rapid off/on taps no longer desync the layer from the dot); the pill's live region only speaks on real state changes; offer arrows sit outside the ellipsised name.

Open items from this round: decoupling the top-centre "Show Census Data" copy from the new toggle's show/hide vocabulary (an owner decision; that pill may be retired); replacing the listener-order/stopImmediatePropagation click-claiming with one delegated controller; sub-44px caret and toggle tap targets (pre-existing); cold arrivals on a shared link get no origin affordance (a documented trade-off).
