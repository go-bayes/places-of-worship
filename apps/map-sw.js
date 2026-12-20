// the public map's service worker: a repeat visit paints from what this
// browser already holds and then checks for newer copies, and a reload with
// no connection shows the last view under the map's offline banner.
//
// it answers only for the public map pages (apps/global/ and each
// apps/regions/<country>/ index page) and what they load: the page itself,
// this site's own scripts and styles, the vendored map library, the country
// data files, and a bounded store of recent place and basemap tiles and of
// the basemap's glyph files (the fonts its labels are drawn with). the last
// two country pages a visitor opened are held back from the oldest-first
// clearing, with every file of this site each one fetched, so the last
// country opened reopens without a connection. it never answers for the
// contributor portal, a review page, a sign-in or any request that carries
// credentials, and it keeps only complete, successful, readable responses
// that reached their address without a redirect. a kept page or file the
// origin later answers with 404 or 410, or marks no-store, is deleted.
//
// withdrawal: set "enabled" to false in apps/sw-switch.json. the page then
// unregisters the worker and deletes its caches on its next load, and the
// worker does the same the next time a map page is opened.
// docs/development/map-service-worker.md gives the steps.
"use strict";

const SW_VERSION = "20261220hb5";
const CACHE_PREFIX = "pow-map-";
// the page cache follows the worker's version; the tile and data caches
// outlive a version, since a tile's address names its own edition
const CACHES = {
  shell: `${CACHE_PREFIX}shell-${SW_VERSION}`,
  data: `${CACHE_PREFIX}data-v1`,
  places: `${CACHE_PREFIX}places-v1`,
  basemap: `${CACHE_PREFIX}basemap-v1`,
  glyphs: `${CACHE_PREFIX}glyphs-v1`,
  // the list of recent country pages and the files each one fetched
  recent: `${CACHE_PREFIX}recent-v1`
};
// entries each cache keeps; past the cap the oldest go first, except those
// a recent country page holds
const CAPS = { shell: 120, data: 40, places: 800, basemap: 1200, glyphs: 80 };
// how many country pages are held, and how many files each holds at most
const RECENT = { pages: 2, files: 60 };
const RECENT_KEY = new URL("map-sw-recent.json", self.location.href).href;
const SWITCH_URL = new URL("sw-switch.json", self.location.href).href;
const BASE_PATH = new URL("./", self.location.href).pathname; // ".../apps/"
const SITE_PATH = new URL("../", self.location.href).pathname; // the site root

let withdrawn = false;

// a public map page: the global map or a country page, by its index
function isMapPage(url) {
  if (url.origin !== self.location.origin) return false;
  const rest = url.pathname.startsWith(BASE_PATH) ? url.pathname.slice(BASE_PATH.length) : null;
  if (rest === null) return false;
  return /^global\/(index\.html)?$/.test(rest) || /^regions\/[a-z][a-z0-9-]*\/(index\.html)?$/.test(rest);
}
// the two guides a card links to (the definition and the evidence guide),
// kept so they open without a connection after a visit to the map. a host
// may serve a guide at its address without ".html" (some redirect the
// ".html" address there), so both forms are answered for. each form is kept
// under its own address; a redirect from one form that ends at the other
// keeps the page under both (see keepPage)
function isGuidePage(url) {
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE_PATH)) return false;
  return /^guides\/(definition|ra)(\.html)?$/.test(url.pathname.slice(BASE_PATH.length));
}
// a country page (not the global map): the key it is kept under, or null
function countryPageKey(url) {
  if (!isMapPage(url)) return null;
  return url.pathname.slice(BASE_PATH.length).startsWith("regions/") ? pageKey(url) : null;
}
// a glyph range from the basemap's font host, as the style's "glyphs"
// template names it: /fonts/<font stack>/<first>-<last>.pbf
function isGlyphRequest(url) {
  return url.hostname === "api.maptiler.com" && /^\/fonts\/[^/]+\/\d+-\d+\.pbf$/.test(url.pathname);
}
// a page this worker answers for: a map page or one of the two guides
function isServedPage(url) {
  return isMapPage(url) || isGuidePage(url);
}
// the key a page is kept under: its path, with a bare directory read as its
// index, and no query
function pageKey(url) {
  const path = url.pathname.endsWith("/") ? `${url.pathname}index.html` : url.pathname;
  return `${url.origin}${path}`;
}
// which cache a request belongs to and how it is read, or null to leave it to
// the network. "first": the cache, else the network (an address that names
// its own version or edition); "fresh": the cache at once, refreshed from the
// network behind it
function routeFor(request) {
  if (request.method !== "GET") return null;
  if (request.headers.has("Authorization")) return null;
  let url;
  try {
    url = new URL(request.url);
  } catch (err) {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  // whole words only: "territorial_authorities" is census data, not a sign-in
  if (/(^|[/._-])(sign-?in|o?auth|portal|convex|verification|review)([/._-]|$)/i.test(`${url.hostname}${url.pathname}`)) return null;
  if (request.mode === "navigate") {
    return isServedPage(url) ? { cache: "shell", read: "fresh", key: pageKey(url), page: true } : null;
  }
  if (url.origin === self.location.origin) {
    if (url.href === SWITCH_URL || url.pathname.endsWith("/map-sw.js")) return null;
    const rest = url.pathname.startsWith(BASE_PATH) ? url.pathname.slice(BASE_PATH.length) : null;
    if (rest !== null) {
      if (rest.startsWith("vendor/")) return { cache: "shell", read: "first", key: url.href };
      if (/^(regions\/_shared|shared|global\/styles)\/[^/]+\.(js|css)$/.test(rest) || rest === "global/config.public.js") {
        return { cache: "shell", read: url.searchParams.has("v") ? "first" : "fresh", key: url.href };
      }
      if (/^guides\/[^/]+\.(js|css)$/.test(rest)) return { cache: "shell", read: "fresh", key: url.href };
      if (/^(regions\/[a-z][a-z0-9-]*|shared)\/data\/[^/]+\.(json|geojson|js)$/.test(rest)) return { cache: "data", read: "fresh", key: url.href };
      // a country's own outline, for its home shade
      if (/^regions\/_shared\/data\/outlines\/[a-z][a-z0-9-]*\.json$/.test(rest)) return { cache: "data", read: "fresh", key: url.href };
      return null;
    }
    if (url.pathname === `${SITE_PATH}schemas/denomination-taxonomy.json`) return { cache: "shell", read: "fresh", key: url.href };
    return null;
  }
  if (url.hostname === "tiles.placemap.org") return { cache: "places", read: "first", key: url.href };
  // a glyph range names its own content and is kept apart from the tiles,
  // so a long pan does not push the label fonts out
  if (isGlyphRequest(url)) return { cache: "glyphs", read: "first", key: url.href };
  // a basemap tile names its own content: the cache first. the style, its
  // tile lists and its sprites (whose addresses carry no edition, and which
  // change with the style) are read fresh
  if (url.hostname === "api.maptiler.com") {
    return { cache: "basemap", read: /^\/(tiles|fonts)\//.test(url.pathname) ? "first" : "fresh", key: url.href };
  }
  if (/(^|\.)basemaps\.cartocdn\.com$/.test(url.hostname)) return { cache: "basemap", read: "first", key: url.href };
  return null;
}
// only a complete, successful, readable response is kept, and only one that
// reached its address without a redirect: a browser refuses a redirected
// response as the answer to a page's navigation
function cacheable(response) {
  // 204 is an empty tile: a complete answer, kept like any other
  if (!response || !response.ok || (response.status !== 200 && response.status !== 204)) return false;
  if (response.type === "opaque" || response.type === "opaqueredirect") return false;
  if (response.redirected) return false;
  return !noStore(response);
}
function noStore(response) {
  const control = (response.headers && response.headers.get("Cache-Control")) || "";
  return /no-store/i.test(control);
}
// the origin's answer withdraws what was kept: the address is gone (404 or
// 410) or the origin asks that it not be stored. a failed connection or a
// server error (5xx) withdraws nothing, so the offline copy stays
function withdrawsCopy(response) {
  if (!response || response.type === "opaque" || response.type === "opaqueredirect") return false;
  return response.status === 404 || response.status === 410 || noStore(response);
}
// whether a redirect from the page kept under key ended at the same page:
// the same key (a directory's index.html sent to the directory), or the same
// guide under its other address (a guide's ".html" address sent to its
// address without it)
function samePage(final, key) {
  if (!isServedPage(final)) return false;
  if (pageKey(final) === key) return true;
  let asked;
  try {
    asked = new URL(key);
  } catch (err) {
    return false;
  }
  return isGuidePage(final) && isGuidePage(asked) && final.pathname.replace(/\.html$/, "") === asked.pathname.replace(/\.html$/, "");
}
function finalUrl(response) {
  try {
    return new URL(response.url);
  } catch (err) {
    return null;
  }
}
// a page fetched with its redirects followed, as a copy that can answer a
// navigation: the response itself when no redirect was followed; a new
// response with the same body, status and headers when the redirect ended at
// the same page; otherwise null
function pageCopy(response, key) {
  if (!response || !response.redirected) return response;
  const final = finalUrl(response);
  if (!final || response.status !== 200 || !samePage(final, key)) return null;
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: response.headers });
}
// the other address a redirect from key established for the same page (the
// guide's address without ".html"), or null
function aliasKey(response, key) {
  if (!response || !response.redirected || response.status !== 200) return null;
  const final = finalUrl(response);
  if (!final || !samePage(final, key)) return null;
  const other = pageKey(final);
  return other === key ? null : other;
}
// a cache to read or write, or null once the worker is withdrawn. a cache
// opened (and so made) while the switch deleted every cache is deleted again
async function openCache(name) {
  if (withdrawn) return null;
  const cache = await caches.open(name);
  if (withdrawn) {
    await caches.delete(name);
    return null;
  }
  return cache;
}
// after a write that may have ended once the worker was withdrawn: the cache
// the write made again is deleted too. true while the worker stands
async function stillStanding(name) {
  if (!withdrawn) return true;
  await caches.delete(name);
  return false;
}
// a kept entry that followed a redirect (kept by an earlier version) is never
// answered: a page that ended at the same page is kept again as a clean
// copy, and anything else is deleted
async function usable(name, key, hit) {
  if (!hit || !hit.redirected) return hit;
  const copy = pageCopy(hit, key);
  const cache = await openCache(CACHES[name]);
  if (!cache) return copy || undefined;
  await cache.delete(key);
  if (!copy) {
    await stillStanding(CACHES[name]);
    return undefined;
  }
  await cache.put(key, copy.clone());
  await stillStanding(CACHES[name]);
  return copy;
}
// the entries to clear past a cap: the oldest first, passing over those a
// recent country page holds
function evictable(keys, cap, held) {
  const out = [];
  const over = keys.length - cap;
  for (const key of keys) {
    if (out.length >= over) break;
    if (!held.has(key)) out.push(key);
  }
  return out;
}
// when each entry was kept while this worker runs: a copy kept moments ago
// (from the page's own load, say) is not fetched again to refresh it
const keptAt = new Map();
const FRESH_FOR_MS = 10 * 60 * 1000;
// keep a response, then let the oldest entries go past the cap. resolves
// true once kept
async function keep(name, key, response) {
  if (withdrawn || !cacheable(response)) return false;
  const cache = await openCache(CACHES[name]);
  if (!cache) return false;
  await cache.put(key, response);
  // withdrawn while writing: the switch deleted every cache before this put
  // ended, so the cache the put made again goes too
  if (!(await stillStanding(CACHES[name]))) return false;
  keptAt.set(key, Date.now());
  const keys = await cache.keys();
  if (keys.length <= CAPS[name]) return true;
  const held = heldKeys(await readRecent());
  for (const url of evictable(keys.map((request) => request.url), CAPS[name], held)) await cache.delete(url);
  return stillStanding(CACHES[name]);
}
// keep a page fetched with its redirects followed: under the address asked
// for and, when the redirect ended at the same page under another address,
// under that address too. resolves true once kept
async function keepPage(name, key, response) {
  const copy = pageCopy(response, key);
  const alias = aliasKey(response, key);
  const second = copy && alias ? copy.clone() : null;
  const kept = await keep(name, key, copy);
  if (kept && second) await keep(name, alias, second);
  return kept;
}
// the origin has withdrawn a kept page or file: the copy is deleted, and
// the recent-page list lets it go. only that address: a guide's other
// address keeps its own copy
async function forget(name, key) {
  keptAt.delete(key);
  const cache = await openCache(CACHES[name]);
  if (!cache) return;
  await cache.delete(key);
  if (!(await stillStanding(CACHES[name]))) return;
  await changeRecent((pages) => withoutRecent(pages, key));
}
// the network's answer for a route: kept, or, when it withdraws the copy,
// the copy deleted
async function settle(route, response) {
  if (withdrawsCopy(response)) return forget(route.cache, route.key);
  return keep(route.cache, route.key, response);
}
async function readFirst(route, request) {
  const cache = await openCache(CACHES[route.cache]);
  let hit = cache ? await usable(route.cache, route.key, await cache.match(route.key)) : undefined;
  // a glyph range an earlier version kept among the basemap tiles
  if (!hit && route.cache === "glyphs") {
    const basemap = await openCache(CACHES.basemap);
    hit = basemap ? await basemap.match(route.key) : undefined;
    if (hit && hit.redirected) hit = undefined;
  }
  if (hit) return hit;
  const response = await fetch(request);
  await keep(route.cache, route.key, response.clone()).catch(() => {});
  return response;
}
// the cache at once, refreshed from the network behind it. a 404, a 410 or
// a no-store answer deletes the kept copy, so a withdrawn page or file is
// answered from the cache at most once more
async function readFresh(route, request, event) {
  const cache = await openCache(CACHES[route.cache]);
  const hit = cache ? await usable(route.cache, route.key, await cache.match(route.key)) : undefined;
  if (hit && keptLately(route.key)) return hit;
  const network = fetch(request).then(async (response) => {
    // a navigation does not follow a redirect: the redirect goes to the
    // browser, which follows it. the worker follows it too, so the address
    // asked for is kept, or its kept copy refreshed, as the page the redirect
    // ends at
    if (route.page && response.type === "opaqueredirect") {
      const follow = refreshPage(route, request.url).catch(() => {});
      if (hit) await follow;
      else extend(event, follow);
    } else {
      await settle(route, response.clone()).catch(() => {});
    }
    return response;
  });
  if (hit) {
    extend(event, network);
    return hit;
  }
  return network;
}
async function refreshPage(route, href) {
  const response = await fetch(href, { credentials: "same-origin" });
  if (withdrawsCopy(response)) return forget(route.cache, route.key);
  return keepPage(route.cache, route.key, response);
}
// a copy kept in the last few minutes is answered as it is, with no refresh
// behind it, so a first visit's files are not downloaded a second time
function keptLately(key, now = Date.now()) {
  const at = keptAt.get(key);
  return Boolean(at) && now - at < FRESH_FOR_MS;
}
// a request from a page that is not a public map page goes to the network.
// the map library fetches tiles from a worker of its own, made from a blob:
// address with no page behind it to read; for tiles alone, which are public
// and carry nothing of the visitor, such a worker counts as the map
async function fromMapPage(event, route) {
  if (route.page || !event.clientId) return true;
  const client = await self.clients.get(event.clientId);
  if (!client) return true;
  if ((route.cache === "places" || route.cache === "basemap" || route.cache === "glyphs") && client.url.startsWith(`blob:${self.location.origin}/`)) return true;
  try {
    return isServedPage(new URL(client.url));
  } catch (err) {
    return false;
  }
}
// the recent country pages, newest first, each with the files of this site
// it fetched: [{ page, files }]. a page opened moves to the front and past
// the limit the oldest drops off, its files left to the caps again
function withRecentPage(pages, key, limit) {
  if (pages.length && pages[0].page === key) return pages;
  const prior = pages.find((p) => p.page === key);
  return [{ page: key, files: prior ? prior.files : [] }, ...pages.filter((p) => p.page !== key)].slice(0, limit);
}
// a file a recent page fetched; past the limit its oldest files drop off.
// a page not in the list is left out
function withRecentFiles(pages, key, files, limit) {
  const at = pages.findIndex((p) => p.page === key);
  if (at < 0) return pages;
  const fresh = files.filter((f, i) => !pages[at].files.includes(f) && files.indexOf(f) === i);
  if (!fresh.length) return pages;
  const next = pages.slice();
  next[at] = { page: key, files: pages[at].files.concat(fresh).slice(-limit) };
  return next;
}
// a page or file the origin withdrew: off the list, as a page and as a file
function withoutRecent(pages, key) {
  if (!pages.some((p) => p.page === key || p.files.includes(key))) return pages;
  return pages.filter((p) => p.page !== key).map((p) => (p.files.includes(key) ? { page: p.page, files: p.files.filter((f) => f !== key) } : p));
}
// every key the recent pages hold: the pages and their files
function heldKeys(pages) {
  const out = new Set();
  for (const p of pages) {
    out.add(p.page);
    for (const f of p.files) out.add(f);
  }
  return out;
}
// the list lives in its own cache, read once while this worker runs, and
// changes one at a time
let recentPages = null;
let recentQueue = Promise.resolve();
async function readRecent() {
  if (recentPages) return recentPages;
  let pages = [];
  try {
    const cache = await openCache(CACHES.recent);
    const hit = cache ? await cache.match(RECENT_KEY) : null;
    const doc = hit ? await hit.json() : null;
    if (doc && Array.isArray(doc.pages)) {
      pages = doc.pages.filter((p) => p && typeof p.page === "string" && Array.isArray(p.files));
    }
  } catch (err) {
    pages = [];
  }
  if (!recentPages) recentPages = pages;
  return recentPages;
}
function changeRecent(change) {
  recentQueue = recentQueue.then(async () => {
    if (withdrawn) return;
    const before = await readRecent();
    const after = change(before);
    if (after === before) return;
    recentPages = after;
    const cache = await openCache(CACHES.recent);
    if (!cache) return;
    await cache.put(RECENT_KEY, new Response(JSON.stringify({ pages: after }), { headers: { "Content-Type": "application/json" } }));
    // withdrawn while writing: nothing stays behind
    await stillStanding(CACHES.recent);
  }).catch(() => {});
  return recentQueue;
}
// a country page opened, or a file of this site one of them fetched
async function noteRecent(event, route) {
  if (route.page) {
    const key = countryPageKey(new URL(event.request.url));
    if (key) await changeRecent((pages) => withRecentPage(pages, key, RECENT.pages));
    return;
  }
  if ((route.cache !== "shell" && route.cache !== "data") || !event.clientId) return;
  const client = await self.clients.get(event.clientId);
  let owner = null;
  try {
    owner = client ? countryPageKey(new URL(client.url)) : null;
  } catch (err) {
    owner = null;
  }
  if (owner) await changeRecent((pages) => withRecentFiles(pages, owner, [route.key], RECENT.files));
}
async function answer(event, route) {
  if (!(await fromMapPage(event, route))) return fetch(event.request);
  return route.read === "first" ? readFirst(route, event.request) : readFresh(route, event.request, event);
}

// the withdrawal switch: false unregisters the worker and deletes every
// cache it made; a missing or unreadable switch changes nothing
async function readSwitch() {
  try {
    // a read that never answers gives up, so it holds no event open
    const limit = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(WARM_FETCH_MS) } : {};
    const response = await fetch(SWITCH_URL, { cache: "no-store", ...limit });
    if (!response.ok) return null;
    const flag = await response.json();
    return flag && typeof flag.enabled === "boolean" ? flag.enabled : null;
  } catch (err) {
    return null;
  }
}
async function withdraw() {
  withdrawn = true;
  recentPages = [];
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX)).map((name) => caches.delete(name)));
  await self.registration.unregister();
}
async function checkSwitch() {
  if ((await readSwitch()) === false) await withdraw();
}

// a release: the pages, scripts and styles an older worker kept are copied
// into this version's page cache before that older cache goes, so the first
// reload without a connection after an update still finds the page. a copy
// needs no network; the next visit online refreshes each page behind it. an
// entry kept after a redirect is carried as a clean copy of the page, or not
// at all
async function carryShell() {
  const names = (await caches.keys()).filter((name) => name.startsWith(`${CACHE_PREFIX}shell-`) && name !== CACHES.shell);
  if (!names.length) return;
  const shell = await openCache(CACHES.shell);
  if (!shell) return;
  for (const name of names) {
    const old = await openCache(name);
    if (!old) return;
    for (const request of await old.keys()) {
      if (await shell.match(request)) continue;
      const response = pageCopy(await old.match(request), request.url);
      if (response) await shell.put(request, response);
    }
  }
  await stillStanding(CACHES.shell);
}
// entries this version's page cache kept after a redirect: a clean copy of
// the page, or deleted
async function cleanShell() {
  const shell = await openCache(CACHES.shell);
  if (!shell) return;
  for (const request of await shell.keys()) await usable("shell", request.url, await shell.match(request));
}
self.addEventListener("install", (event) => {
  self.skipWaiting();
  if (event && typeof event.waitUntil === "function") event.waitUntil(carryShell().catch(() => {}));
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    // a first install was registered by a page that has just read the
    // switch, so the switch is read again only when an earlier worker's
    // caches show this is an update
    const update = (await caches.keys()).some((name) => name.startsWith(CACHE_PREFIX));
    // anything the old worker kept since this one installed comes across too
    await carryShell().catch(() => {});
    await cleanShell().catch(() => {});
    const current = new Set(Object.values(CACHES));
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && !current.has(name)).map((name) => caches.delete(name)));
    await self.clients.claim();
    // not awaited: an activating worker answers no request, so a slow read
    // would hold every page load; each page load reads the switch again
    if (update) checkSwitch().catch(() => {});
  })());
});
// the signed-in panel's scripts and styles: never kept, and always
// revalidated with the host, so a page of any age gets the current panel and
// never a copy the browser's own cache still holds
function isPanelFile(request) {
  if (request.method !== "GET" || request.mode === "navigate") return false;
  let url;
  try {
    url = new URL(request.url);
  } catch (err) {
    return false;
  }
  return url.origin === self.location.origin && url.pathname.startsWith(`${BASE_PATH}global/panel/`) && /\.(js|css)$/.test(url.pathname);
}
self.addEventListener("fetch", (event) => {
  if (withdrawn) return;
  if (isPanelFile(event.request)) {
    answerWith(event, fetch(event.request, { cache: "no-cache" }));
    return;
  }
  const route = routeFor(event.request);
  if (!route) return;
  // an updated worker waiting to take over reads the switch itself once it
  // activates, so this worker starts no read that would hold the update back
  if (route.page && !superseded()) extend(event, checkSwitch());
  extend(event, noteRecent(event, route));
  answerWith(event, answer(event, route));
});
// the page names what it loaded on its first visit, before this worker
// answered for it, so that a first reload without a connection still finds
// the page and its scripts and styles
// the scripts and styles a page names, as same-origin addresses
function pageAssets(html, base) {
  const out = [];
  for (const [tag] of String(html || "").matchAll(/<(?:script|link)\b[^>]*>/g)) {
    const isLink = tag.startsWith("<link");
    if (isLink && !/\srel="stylesheet"/.test(tag)) continue;
    const attr = tag.match(isLink ? /\shref="([^"]+)"/ : /\ssrc="([^"]+)"/);
    if (!attr) continue;
    try {
      const url = new URL(attr[1], base);
      if (url.origin === self.location.origin) out.push(url.href);
    } catch (err) {
      // not an address
    }
  }
  return out;
}
// what the worker fetches for itself (the files a first visit loaded before
// the worker answered, the pages a visitor may open next) is read from the
// browser's own cache where it holds the file, and each address is fetched
// once however many lists name it: a page and the next page name the same
// scripts, and the map library is the largest file of all
// resolves true once the file is kept (or was kept already), false when it
// could not be had or the worker has been withdrawn
const warming = new Map();
// an updated worker waiting to take over. the warm-up stops for it: a
// browser activates a waiting worker (even one that skipped waiting) only
// once the worker in control has no event still running, and the warm-up
// runs inside the page's message event, so a long warm-up on a slow
// connection would hold the update back
function superseded() {
  const reg = self.registration;
  return Boolean(reg && (reg.installing || reg.waiting));
}
// a warm-up fetch gives up after this long, so no request that never answers
// holds the worker's event open
const WARM_FETCH_MS = 20000;
// the events this worker holds open: what each extends (waitUntil) is let go
// after WARM_FETCH_MS whatever it waits on, so an unanswered read holds
// back an updated worker for at most that long; a page's own request
// (respondWith) is counted, never cut short. the counts are read by the
// portal kit's a1 test
const holding = { waitUntil: 0, respondWith: 0 };
function bounded(promise) {
  let timer;
  const limit = new Promise((resolve) => { timer = setTimeout(resolve, WARM_FETCH_MS); });
  return Promise.race([Promise.resolve(promise).catch(() => {}), limit]).finally(() => clearTimeout(timer));
}
function extend(event, promise) {
  holding.waitUntil += 1;
  event.waitUntil(bounded(promise).finally(() => { holding.waitUntil -= 1; }));
}
function answerWith(event, promise) {
  holding.respondWith += 1;
  const done = () => { holding.respondWith -= 1; };
  Promise.resolve(promise).then(done, done);
  event.respondWith(promise);
}
function warmKeep(name, key, href, init = {}) {
  let pending = warming.get(key);
  if (!pending) {
    pending = (async () => {
      const cache = await openCache(CACHES[name]);
      if (!cache) return false;
      if (await usable(name, key, await cache.match(key))) return !withdrawn;
      try {
        // a page the host redirects (a guide's ".html" address, say) is
        // kept as a clean copy under its own key, and under the address the
        // redirect ended at
        const limit = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(WARM_FETCH_MS) } : {};
        return await keepPage(name, key, await fetch(href, { ...init, cache: "force-cache", ...limit }));
      } catch (err) {
        // offline already, or refused: left for the next visit
        return false;
      }
    })();
    warming.set(key, pending);
    // a file that could not be had is tried afresh next time
    pending.then((done) => { if (!done) warming.delete(key); });
  }
  return pending;
}
// the tiles, glyphs and style files the opening view drew before this
// worker answered for the page, as the page lists them: the public tile and
// basemap addresses alone, at most WARM_TILES of them
const WARM_TILES = 80;
function openingFiles(urls) {
  const out = [];
  for (const href of Array.isArray(urls) ? urls : []) {
    let request;
    try {
      request = new Request(new URL(href).href);
    } catch (err) {
      continue;
    }
    const route = routeFor(request);
    if (!route || !["places", "basemap", "glyphs"].includes(route.cache)) continue;
    if (!out.some((r) => r.key === route.key)) out.push({ href: request.url, cache: route.cache, key: route.key });
  }
  return out.slice(-WARM_TILES);
}
// read from the browser's cache, which holds them from the page's own load,
// and kept, so the opening view draws without a connection on the next visit
async function warmOpening(urls) {
  for (const item of openingFiles(urls)) {
    if (withdrawn || superseded()) return;
    await warmKeep(item.cache, item.key, item.href, { mode: "cors", credentials: "omit" });
  }
}
// the basemap style and tile lists the page already holds as data, kept as
// they are, so the worker never asks for them again: [{ url, json }], the
// basemap's own addresses alone
function heldFiles(held) {
  const out = [];
  for (const item of Array.isArray(held) ? held : []) {
    if (!item || typeof item.url !== "string" || !item.json || typeof item.json !== "object") continue;
    let request;
    try {
      request = new Request(new URL(item.url).href);
    } catch (err) {
      continue;
    }
    const route = routeFor(request);
    if (!route || route.cache !== "basemap" || !/\.json$/.test(new URL(request.url).pathname)) continue;
    if (!out.some((r) => r.key === route.key)) out.push({ key: route.key, body: JSON.stringify(item.json) });
  }
  return out;
}
async function keepHeld(held, empty) {
  const basemap = await openCache(CACHES.basemap);
  if (!basemap) return;
  for (const item of heldFiles(held)) {
    if (await basemap.match(item.key)) continue;
    await keep("basemap", item.key, new Response(item.body, { status: 200, headers: { "Content-Type": "application/json" } }));
  }
  // the place tiles that came back empty (204, no body) are kept as that
  // answer, which the browser's own cache does not hold to be read again
  const places = await openCache(CACHES.places);
  if (!places) return;
  for (const item of openingFiles(empty).filter((r) => r.cache === "places")) {
    if (await places.match(item.key)) continue;
    await keep("places", item.key, new Response(null, { status: 204 }));
  }
}
// returns the keys of what it kept or found kept
async function warmUrls(urls) {
  const kept = [];
  for (const href of urls.slice(0, 40)) {
    if (superseded()) break;
    let url;
    try {
      url = new URL(href, self.location.href);
    } catch (err) {
      continue;
    }
    const request = new Request(url.href);
    const page = isServedPage(url);
    const route = page ? { cache: "shell", key: pageKey(url), page: true } : routeFor(request);
    if (!route || route.cache !== "shell") continue;
    if (await warmKeep("shell", route.key, request.url)) kept.push(route.key);
  }
  return kept;
}
// the data files a page's own text names ("data/adm1.geojson" and the like
// in its config), as same-origin addresses the data cache takes
function pageDataFiles(html, base) {
  const out = [];
  for (const [, path] of String(html || "").matchAll(/["'](\.{0,2}\/?[\w./-]*data\/[\w./-]+\.(?:json|geojson)(?:\?v=\w+)?)["']/g)) {
    try {
      const url = new URL(path, base);
      const route = routeFor(new Request(url.href));
      if (route && route.cache === "data" && !out.includes(url.href)) out.push(url.href);
    } catch (err) {
      // not an address
    }
  }
  return out;
}
// a country page loaded before this worker answered for it names what it
// loaded: the page becomes the most recent, holding its scripts and styles,
// and the data files its text names that this browser already holds from
// that load (read from the browser's own cache only, never the network).
// loaded, when the page sends it, lists the files the page fetched: a file
// the page named but never fetched is not asked for at all
function loadedDataFiles(files, loaded) {
  if (!Array.isArray(loaded)) return files;
  const fetched = new Set(loaded.map((href) => String(href).split("#")[0]));
  return files.filter((href) => fetched.has(href));
}
async function warmFrom(source, urls, loaded) {
  let key = null;
  try {
    key = source && source.url ? countryPageKey(new URL(source.url)) : null;
  } catch (err) {
    key = null;
  }
  if (key) await changeRecent((pages) => withRecentPage(pages, key, RECENT.pages));
  const kept = await warmUrls(urls);
  if (!key) return;
  const shell = await openCache(CACHES.shell);
  const data = await openCache(CACHES.data);
  if (!shell || !data) return;
  const page = await shell.match(key);
  for (const href of page ? loadedDataFiles(pageDataFiles(await page.text(), key), loaded).slice(0, RECENT.files) : []) {
    if (superseded()) break;
    if (await data.match(href)) {
      kept.push(href);
      continue;
    }
    try {
      const response = await fetch(href, { cache: "only-if-cached", mode: "same-origin" });
      await keep("data", href, response);
      if (cacheable(response)) kept.push(href);
    } catch (err) {
      // not loaded by the page, or not held: left for the next visit
    }
  }
  await changeRecent((pages) => withRecentFiles(pages, key, kept.filter((k) => k !== key), RECENT.files));
}
// other pages a visitor is likely to open next (the other map page, the
// home country's page, the two guides): each page and the scripts and
// styles it names, fetched one after another while the map is idle
async function warmPages(urls) {
  for (const href of urls.slice(0, 6)) {
    if (superseded()) return;
    let url;
    try {
      url = new URL(href, self.location.href);
    } catch (err) {
      continue;
    }
    if (!isServedPage(url)) continue;
    if (!(await warmKeep("shell", pageKey(url), url.href))) continue;
    const shell = await openCache(CACHES.shell);
    if (!shell) return;
    const response = await shell.match(pageKey(url));
    if (!response || !response.ok) continue;
    await warmUrls(pageAssets(await response.text(), url.href));
  }
}
self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (withdrawn) return;
  if (data.type === "warm-pages" && Array.isArray(data.urls)) {
    extend(event, warmPages(data.urls));
    return;
  }
  if (data.type !== "warm" || !Array.isArray(data.urls)) return;
  extend(event, keepHeld(data.held, data.empty).then(() => warmFrom(event.source, data.urls, data.loaded)).then(() => warmOpening(data.opening)));
});

// for the worker's tests
self.__powMapSw = { version: SW_VERSION, holding, CACHES, CAPS, RECENT, keptAt, routeFor, cacheable, withdrawsCopy, pageCopy, aliasKey, withoutRecent, isMapPage, isGuidePage, pageKey, pageAssets, warmPages, warmUrls, isGlyphRequest, countryPageKey, pageDataFiles, loadedDataFiles, heldFiles, withRecentPage, withRecentFiles, heldKeys, evictable, openingFiles, keptLately };
