# Apps

GitHub Pages currently serves `religionmap.org`, and Cloudflare Pages serves `places-of-worship.pages.dev` and branch previews pending the custom-domain cutover. See the [hosting guide](../docs/development/cloudflare-pages-hosting.md).

## Structure

- `global/` — primary world map (MapLibre GL JS), signed-in contribution/review panels, and preview batch review.
- `regions/` — 102 country data maps sharing `regions/_shared/region-map.js`, plus the directory hub at `regions/index.html` and the legacy contributor/review portal surfaces under `regions/nz/`.
- `guides/` — four public guides (`definition.html`, `acknowledgements.html`, `ra.html`, `pi.html`) with shared navigation.
- `shared/` — cross-app modules (boot home camera, region resolver, shell CSS, country registry).
- `labs/` — unlinked experimental visualisations (`lamps/`, `relief/`, marked `noindex`).

The root `index.html` redirects straight to `apps/global/`.
