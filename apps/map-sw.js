// the public map's service worker: a repeat visit paints from what this
// browser already holds and then checks for newer copies, and a reload with
// no connection shows the last view under the map's offline banner.
//
// it answers only for the public map pages (apps/global/ and each
// apps/regions/<country>/ index page) and what they load: the page itself,
// this site's own scripts and styles, the vendored map library, the country
// data files, and a bounded store of recent place and basemap tiles. it
// never answers for the contributor portal, a review page, a sign-in or any
// request that carries credentials, and it keeps only complete, successful,
// readable responses.
//
// withdrawal: set "enabled" to false in apps/sw-switch.json. the page then
// unregisters the worker and deletes its caches on its next load, and the
// worker does the same the next time a map page is opened.
// docs/development/map-service-worker.md gives the steps.
"use strict";

const SW_VERSION = "20261205a";
const CACHE_PREFIX = "pow-map-";
// the page cache follows the worker's version; the tile and data caches
// outlive a version, since a tile's address names its own edition
const CACHES = {
  shell: `${CACHE_PREFIX}shell-${SW_VERSION}`,
  data: `${CACHE_PREFIX}data-v1`,
  places: `${CACHE_PREFIX}places-v1`,
  basemap: `${CACHE_PREFIX}basemap-v1`
};
// entries each cache keeps; past the cap the oldest go first
const CAPS = { shell: 120, data: 40, places: 800, basemap: 1200 };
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
// kept so they open without a connection after a visit to the map
function isGuidePage(url) {
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE_PATH)) return false;
  return /^guides\/(definition|ra)\.html$/.test(url.pathname.slice(BASE_PATH.length));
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
  // a basemap tile, glyph range or sprite names its own content: the cache
  // first. the style and its tile lists are read fresh
  if (url.hostname === "api.maptiler.com") {
    return { cache: "basemap", read: /^\/(tiles|fonts|sprites)\//.test(url.pathname) ? "first" : "fresh", key: url.href };
  }
  if (/(^|\.)basemaps\.cartocdn\.com$/.test(url.hostname)) return { cache: "basemap", read: "first", key: url.href };
  return null;
}
// only a complete, successful, readable response is kept
function cacheable(response) {
  // 204 is an empty tile: a complete answer, kept like any other
  if (!response || !response.ok || (response.status !== 200 && response.status !== 204)) return false;
  if (response.type === "opaque" || response.type === "opaqueredirect") return false;
  const control = (response.headers && response.headers.get("Cache-Control")) || "";
  return !/no-store/i.test(control);
}
// keep a response, then let the oldest entries go past the cap
async function keep(name, key, response) {
  if (withdrawn || !cacheable(response)) return;
  const cache = await caches.open(CACHES[name]);
  await cache.put(key, response);
  const keys = await cache.keys();
  const over = keys.length - CAPS[name];
  for (let i = 0; i < over; i += 1) await cache.delete(keys[i]);
}
async function readFirst(route, request) {
  const cache = await caches.open(CACHES[route.cache]);
  const hit = await cache.match(route.key);
  if (hit) return hit;
  const response = await fetch(request);
  await keep(route.cache, route.key, response.clone()).catch(() => {});
  return response;
}
async function readFresh(route, request, event) {
  const cache = await caches.open(CACHES[route.cache]);
  const hit = await cache.match(route.key);
  const network = fetch(request).then(async (response) => {
    await keep(route.cache, route.key, response.clone()).catch(() => {});
    return response;
  });
  if (hit) {
    event.waitUntil(network.catch(() => {}));
    return hit;
  }
  return network;
}
// a request from a page that is not a public map page goes to the network.
// the map library fetches tiles from a worker of its own, made from a blob:
// address with no page behind it to read; for tiles alone, which are public
// and carry nothing of the visitor, such a worker counts as the map
async function fromMapPage(event, route) {
  if (route.page || !event.clientId) return true;
  const client = await self.clients.get(event.clientId);
  if (!client) return true;
  if ((route.cache === "places" || route.cache === "basemap") && client.url.startsWith(`blob:${self.location.origin}/`)) return true;
  try {
    return isServedPage(new URL(client.url));
  } catch (err) {
    return false;
  }
}
async function answer(event, route) {
  if (!(await fromMapPage(event, route))) return fetch(event.request);
  return route.read === "first" ? readFirst(route, event.request) : readFresh(route, event.request, event);
}

// the withdrawal switch: false unregisters the worker and deletes every
// cache it made; a missing or unreadable switch changes nothing
async function readSwitch() {
  try {
    const response = await fetch(SWITCH_URL, { cache: "no-store" });
    if (!response.ok) return null;
    const flag = await response.json();
    return flag && typeof flag.enabled === "boolean" ? flag.enabled : null;
  } catch (err) {
    return null;
  }
}
async function withdraw() {
  withdrawn = true;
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
// needs no network; the next visit online refreshes each page behind it
async function carryShell() {
  const names = (await caches.keys()).filter((name) => name.startsWith(`${CACHE_PREFIX}shell-`) && name !== CACHES.shell);
  if (!names.length) return;
  const shell = await caches.open(CACHES.shell);
  for (const name of names) {
    const old = await caches.open(name);
    for (const request of await old.keys()) {
      if (await shell.match(request)) continue;
      const response = await old.match(request);
      if (response) await shell.put(request, response);
    }
  }
}
self.addEventListener("install", (event) => {
  self.skipWaiting();
  if (event && typeof event.waitUntil === "function") event.waitUntil(carryShell().catch(() => {}));
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    // anything the old worker kept since this one installed comes across too
    await carryShell().catch(() => {});
    const current = new Set(Object.values(CACHES));
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && !current.has(name)).map((name) => caches.delete(name)));
    await self.clients.claim();
    await checkSwitch();
  })());
});
self.addEventListener("fetch", (event) => {
  if (withdrawn) return;
  const route = routeFor(event.request);
  if (!route) return;
  if (route.page) event.waitUntil(checkSwitch());
  event.respondWith(answer(event, route));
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
async function warmUrls(urls) {
  for (const href of urls.slice(0, 40)) {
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
    const cache = await caches.open(CACHES.shell);
    if (await cache.match(route.key)) continue;
    try {
      const response = await fetch(request);
      await keep("shell", route.key, response);
    } catch (err) {
      // offline already: nothing to keep
    }
  }
}
// other pages a visitor is likely to open next (the other map page, the
// home country's page, the two guides): each page and the scripts and
// styles it names, fetched one after another while the map is idle
async function warmPages(urls) {
  for (const href of urls.slice(0, 6)) {
    let url;
    try {
      url = new URL(href, self.location.href);
    } catch (err) {
      continue;
    }
    if (!isServedPage(url)) continue;
    const cache = await caches.open(CACHES.shell);
    let response = await cache.match(pageKey(url));
    if (!response) {
      try {
        response = await fetch(new Request(url.href));
        await keep("shell", pageKey(url), response.clone());
      } catch (err) {
        return;
      }
    }
    if (!response || !response.ok) continue;
    await warmUrls(pageAssets(await response.text(), url.href));
  }
}
self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (withdrawn) return;
  if (data.type === "warm-pages" && Array.isArray(data.urls)) {
    event.waitUntil(warmPages(data.urls).catch(() => {}));
    return;
  }
  if (data.type !== "warm" || !Array.isArray(data.urls)) return;
  event.waitUntil(warmUrls(data.urls).catch(() => {}));
});

// for the worker's tests
self.__powMapSw = { CACHES, CAPS, routeFor, cacheable, isMapPage, isGuidePage, pageKey, pageAssets, warmPages };
