# The public map's service worker

The public map pages (the global map at `apps/global/` and each country page at `apps/regions/<country>/`) register a small service worker, `apps/map-sw.js`. It keeps, in the visitor's browser:

- the map page itself, read from the cache at once and refreshed from the network behind it, so a repeat visit paints straight away and the next visit after a release gets the new page;
- this site's own scripts and styles (a stamped address, `?v=`, is read from the cache; an unstamped one is refreshed behind the cached copy), the vendored map library and the country data files;
- the most recent place tiles (`tiles.placemap.org`, at most 800) and basemap tiles and styles (`api.maptiler.com`, the CARTO fallback, at most 1,200). Past either cap the oldest entries are deleted first;
- the basemap's glyph files, the font ranges its labels are drawn with (`api.maptiler.com/fonts/<font stack>/<range>.pbf`, named by the style's `glyphs` template), in a cache of their own (`pow-map-glyphs-v1`, at most 80). A glyph range is read from the cache without asking the network, so a long pan across many tiles no longer pushes the label fonts out, and a reload or a visit without a connection does not fetch them again;
- the last two country pages a visitor opened. The worker lists them, newest first, with the files of this site each one fetched (its scripts and styles, the vendored map library, and its census `data/*.json` and `*.geojson` files, at most 60 per page) in `pow-map-recent-v1`. The page and shared-file caps pass over these entries, so the last country opened reopens without a connection even after other pages have filled the caches. Opening a third country takes the oldest off the list, and its entries return to the ordinary oldest-first clearing. A country page loaded before the worker answered for it (a first visit) joins the list with the scripts and styles it names, and with the census files its configuration names that the browser already holds from that load: the worker reads those from the browser's own HTTP cache only (`cache: "only-if-cached"`), so a census level the page never loaded is not downloaded. The page also lists the public tiles, glyph ranges and style files its opening view drew (at most 80, read from the browser's resource timing); the worker reads those from the browser's HTTP cache and keeps them in the tile, basemap and glyph caches, so the opening view draws without a connection on the next visit. Any other address in that list is not fetched.

A first visit downloads nothing twice. Everything the worker fetches for itself (the page and the files it loaded before the worker answered, the opening view's tiles, and the pages a visitor may open next) is fetched with `cache: "force-cache"`, so the browser's HTTP cache answers for whatever the page has already loaded, and each address is fetched once however many lists name it (a page and the next page name the same scripts, and the map library is the largest file). Once the worker controls the page, it keeps the responses that pass through it, and a file it kept in the last ten minutes is answered as it is, with no refresh behind it. Of the pages a visitor may open next, a first visit keeps only the other map page (from the global map, the home country's page; from a country page, the global map): a small page whose scripts the browser already holds, so the country page opens without a connection after one visit to the world map. The two guides are fetched only on a visit the worker already answered. A first visit with the worker transfers within a few per cent of the same visit without it.

A reload without a connection shows the last view from what was kept, under the map's existing offline banner.

Before the recent-page list, a country page and its files shared the page cache (120 entries, which also holds every stamped script and style kept across releases) and the data cache (40 entries, shared by every country) with everything else, and both are cleared oldest first. The global map warms the visitor's home country page on every visit, so that page kept returning to the cache; another country opened once, such as Vanuatu, had nothing to bring it back and could be cleared before the next visit without a connection.

The worker answers for nothing else. It leaves to the network the contributor portal and review pages, any sign-in, any request that carries an `Authorization` header, and anything that is not a `GET`. A request made by a page that is not a public map page goes to the network and is not kept. It keeps only complete, successful (200), readable responses: a failed, refused, opaque or `no-store` response is passed on and never stored.

## The basemap key in kept addresses

The basemap's style, tile lists, tiles and glyph ranges come from `api.maptiler.com` with the map's key in the query (`?key=…`), and the worker keeps them under their full address, key included. That key is the public browser key the page itself sends with every basemap request, visible to anyone who opens the page; MapTiler restricts it to the site's own referrers, so it grants nothing outside those pages. Kept under the full address, a response is found again by the same request the map makes, and a change of key starts afresh rather than serving a copy fetched under the old one. The kept entries are deleted with every other cache when the worker is withdrawn.

## Withdrawing it

The worker is withdrawn by one switch, `apps/sw-switch.json`:

```json
{
  "enabled": true
}
```

1. Set `"enabled"` to `false` and deploy. The file is served with `Cache-Control: no-store` (`_headers`), so the change reaches the next request.
2. On its next load, each map page reads the switch, unregisters the worker and deletes every cache whose name starts with `pow-map-`. The worker reads the same switch whenever a map page is opened and when it activates, and does the same: it deletes its caches, unregisters itself and answers no further request.
3. Keep `apps/map-sw.js` in place while visitors may still hold the worker, so that their browsers can fetch it, read the switch and withdraw. Remove the registration code in `apps/regions/_shared/region-map.js` (the block headed "the map's service worker") only after that.

A missing or unreadable switch (offline, for example) changes nothing: the page registers no new worker, and a worker already in place stays as it is. Setting `"enabled"` back to `true` lets pages register the worker again.

## Releasing a new version

The worker's page cache is named with `SW_VERSION` in `apps/map-sw.js`. Changing it and deploying replaces the old page cache when the new worker activates; the tile caches are kept, since a tile's address names its own edition. Before the old page cache goes, the new worker copies its pages, scripts and styles into the new one (on install, and again on activation for anything kept in between), so the first reload without a connection after a release still finds the page; the next visit online refreshes each page behind it. A release that only restamps scripts and styles needs no change to the worker: the new page names the new stamps, which are fetched and kept on first use.

## Tests

`apps/shared/map-sw.test.cjs` runs the worker in Node against a fake cache store and network (`node apps/shared/map-sw.test.cjs`; CI runs it with the other `apps/shared` tests). It checks that a cached tile read leaves the tile in the cache, that a first reload without a connection gets the kept page and script, that a 404, a 500, an opaque or a `no-store` response is never kept, that a full cache deletes its oldest entries first, that the switch unregisters the worker and deletes its caches, that portal pages, sign-ins, credentials and `POST` requests are left to the network, that a new version's activation deletes the old page cache and keeps the tile caches, that the first reload without a connection after a release gets the page and its script the old version kept, that glyph ranges are kept in their own capped cache and read again without the network, that the opening view's tiles and glyph ranges a first visit lists are kept and no other address is fetched, that the worker's own fetches read the browser's cache first (`force-cache`) and fetch each address once when a page and the next pages name the same files, that a file kept moments ago is answered without a refresh, and that the last country page opened, with its script and census files, outlasts the caps and reopens without a connection until two newer country pages replace it.
