// map-boot.js: the opening view's network work, begun while the page's
// larger scripts are still on their way. it runs as a plain script straight
// after the page's REGION_CONFIG and starts the opening requests:
//   - the basemap style, plus its source tile lists if it arrives first;
//   - the place tiles under the opening camera.
// the runtime (region-map.js) takes the style and any prefetched tile lists
// from window.PowBoot. once the runtime is ready for the style, MapLibre can
// request any unstarted tile lists alongside the place layers.
(function () {
  "use strict";
  var w = window;

  // the place tiles, as the runtime names them (CONFIG.tiles in region-map.js;
  // a test keeps the two the same)
  var OVERVIEW_TILES = "https://tiles.placemap.org/places-overview-v2-20260901-grid/{z}/{x}/{y}";
  var PLACES_TILES = "https://tiles.placemap.org/places-v2-20260901-grid/{z}/{x}/{y}";
  var OVERVIEW_MAX_ZOOM = 5;
  var PLACES_MIN_ZOOM = 6;
  var TILE_SIZE = 512;
  // the runtime's phone test and its least zoom for each kind of screen
  var PHONE_MEDIA = "(max-width: 640px), (pointer: coarse) and (max-height: 480px)";
  var MIN_ZOOM = { phone: 3.0, desktop: 1.5 };

  function styleUrl(key) {
    var choice = openingStyle || (w.REGION_CONFIG && w.REGION_CONFIG.defaultBasemap);
    var style = choice === "satellite" || choice === "toner" ? choice : "backdrop";
    return "https://api.maptiler.com/maps/" + style + "/style.json?key=" + encodeURIComponent(key);
  }

  // "#map=zoom/lat/lng[/bearing/pitch]" as the runtime reads it, or null
  function hashParam(hash, name) {
    var segs = String(hash || "").replace(/^#/, "").split("&");
    for (var i = 0; i < segs.length; i += 1) {
      if (segs[i].indexOf(name + "=") === 0) {
        try {
          return decodeURIComponent(segs[i].slice(name.length + 1));
        } catch (err) {
          return null;
        }
      }
    }
    return null;
  }
  function cameraFromHash(value) {
    var parts = String(value || "").split("/").map(Number);
    if (parts.length < 3 || !isFinite(parts[0]) || !isFinite(parts[1]) || !isFinite(parts[2])) return null;
    if (parts[1] < -90 || parts[1] > 90) return null;
    return { center: [parts[2], parts[1]], zoom: parts[0] };
  }
  // the visitor's own country, named by the device's time zone, where the
  // page asks for it (the runtime's homeCamera)
  function homeCamera(rc, table, zone, forced) {
    if (!rc || rc.homeView !== "auto" || !table || !table.zones || !table.cameras) return null;
    var code = forced && table.cameras[forced] ? forced : (zone && table.zones[zone]) || null;
    var camera = code ? table.cameras[code] : null;
    if (!camera || camera.length !== 3 || !camera.every(isFinite)) return null;
    return { center: [camera[0], camera[1]], zoom: camera[2] };
  }
  // the camera the map opens on: a link's own, else the visitor's country,
  // else the page's; held to the least zoom the map allows
  function openingCamera(rc, hash, table, zone, forced, phone) {
    var camera = cameraFromHash(hashParam(hash, "map")) || homeCamera(rc, table, zone, forced) ||
      (rc && rc.center ? { center: rc.center, zoom: rc.initialZoom } : null);
    if (!camera || !isFinite(camera.zoom)) return null;
    var least = rc && (rc.enableDensity || rc.homeView === "world") ? 0 : phone ? MIN_ZOOM.phone : MIN_ZOOM.desktop;
    return { center: camera.center, zoom: Math.min(18, Math.max(least, camera.zoom)) };
  }

  // the tiles a flat (unpitched, unrotated) view of width × height css
  // pixels needs at the source's zoom, as the map library chooses them:
  // whole zoom below the camera's, held between the source's zooms, columns
  // wrapped round the world
  function coveringTiles(center, zoom, width, height, minzoom, maxzoom) {
    var z = Math.max(minzoom, Math.min(maxzoom, Math.floor(zoom)));
    var n = Math.pow(2, z);
    var scale = TILE_SIZE * Math.pow(2, zoom);
    var lat = Math.max(-85.051129, Math.min(85.051129, center[1]));
    var cx = ((center[0] + 180) / 360) * scale;
    var sin = Math.sin((lat * Math.PI) / 180);
    var cy = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
    var tile = scale / n;
    var x0 = Math.floor((cx - width / 2) / tile);
    var x1 = Math.floor((cx + width / 2 - 1e-9) / tile);
    var y0 = Math.max(0, Math.floor((cy - height / 2) / tile));
    var y1 = Math.min(n - 1, Math.floor((cy + height / 2 - 1e-9) / tile));
    var out = [];
    var seen = {};
    for (var y = y0; y <= y1; y += 1) {
      for (var x = x0; x <= x1; x += 1) {
        var wx = ((x % n) + n) % n;
        var id = z + "/" + wx + "/" + y;
        if (seen[id]) continue;
        seen[id] = true;
        out.push([z, wx, y]);
      }
    }
    return out;
  }
  // the place-tile addresses for the opening view: the overview below the
  // places tier's first zoom, the places tier from it
  function placeTileUrls(camera, width, height) {
    if (!camera) return [];
    var overview = camera.zoom < PLACES_MIN_ZOOM;
    var template = overview ? OVERVIEW_TILES : PLACES_TILES;
    var tiles = overview
      ? coveringTiles(camera.center, camera.zoom, width, height, 0, OVERVIEW_MAX_ZOOM)
      : coveringTiles(camera.center, camera.zoom, width, height, PLACES_MIN_ZOOM, 18);
    return tiles.map(function (t) {
      return template.replace("{z}", t[0]).replace("{x}", t[1]).replace("{y}", t[2]);
    });
  }

  var boot = {
    styleUrl: styleUrl,
    openingCamera: openingCamera,
    coveringTiles: coveringTiles,
    placeTileUrls: placeTileUrls,
    OVERVIEW_TILES: OVERVIEW_TILES,
    PLACES_TILES: PLACES_TILES,
    // a source's tile list by its address, once it has arrived
    tilejson: {},
    style: null,
    // once the style and any prefetched tile lists have settled:
    // { url, style }, and ready resolves to the same
    held: null,
    ready: null,
    runtimeReady: false
  };
  w.PowBoot = boot;

  var rc = w.REGION_CONFIG;
  var key = w.MAPTILER_API_KEY;
  if (!rc || typeof w.fetch !== "function") return;
  // the same request the map library makes: no credentials across origins
  var get = function (url) {
    return w.fetch(url, { mode: "cors", credentials: "same-origin" });
  };
  var json = function (url) {
    return get(url).then(function (res) {
      return res.ok ? res.json() : null;
    });
  };

  var camera = null;
  try {
    var zone = null;
    var forced = null;
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone || null;
    } catch (err) {}
    try {
      forced = w.sessionStorage.getItem("dm-home");
    } catch (err) {}
    var phone = typeof w.matchMedia === "function" && w.matchMedia(PHONE_MEDIA).matches;
    camera = openingCamera(rc, w.location.hash, w.POW_TZ_HOME, zone, forced, phone);
  } catch (err) {
    camera = null;
  }

  // Start the same style the map will use, even on return visits. A saved
  // specialist style stays with the runtime, which knows the full menu.
  var openingStyle = null;
  var deferStyle = false;
  function stored(name) {
    try { return w.localStorage.getItem(name); } catch (err) { return null; }
  }
  if (rc.defaultBasemap !== "satellite") {
    var preview = /^(?![0-9a-f]{8}\.)[a-z0-9-]+\.places-of-worship\.pages\.dev$/.test(w.location && w.location.hostname);
    if (stored(preview ? "powConvexAuth:preview:v1" : "powConvexAuth:v1")) {
      var saved = stored("powBackdropChoice:v1");
      if (saved) {
        if (["backdrop", "satellite", "toner"].includes(saved)) openingStyle = saved;
        else deferStyle = true;
      } else if (camera) {
        openingStyle = camera.zoom >= 16 ? "satellite" : "backdrop";
      } else deferStyle = true;
    }
  }
  if (key && !deferStyle && !key.includes("REPLACE_WITH_MAPTILER_KEY")) {
    var lists = [];
    boot.style = json(styleUrl(key)).then(function (style) {
      if (!style || !style.sources) return null;
      if (boot.runtimeReady) return style;
      Object.keys(style.sources).forEach(function (id) {
        var url = style.sources[id] && style.sources[id].url;
        if (typeof url !== "string" || !/^https:\/\//.test(url)) return;
        lists.push(json(url).then(function (tj) {
          if (tj && Array.isArray(tj.tiles)) boot.tilejson[url] = tj;
        }).catch(function () {}));
      });
      return style;
    }).catch(function () {
      return null;
    });
    boot.ready = boot.style.then(function (style) {
      return Promise.all(lists).then(function () {
        boot.held = style ? { url: styleUrl(key), style: style } : null;
        return boot.held;
      });
    });
  }

  var urls = placeTileUrls(camera, w.innerWidth || 0, w.innerHeight || 0);
  // a view wider than a few tiles is left to the map library
  if (urls.length && urls.length <= 12) {
    urls.forEach(function (url) {
      get(url).then(function (res) {
        // read to the end so the browser keeps it whole
        return res.arrayBuffer();
      }).catch(function () {});
    });
  }
  boot.placeTiles = urls;
  boot.taxonomy = json((rc.schemaBase || "../../../schemas/") + "denomination-taxonomy.json").catch(function () {
    return null;
  });
})();
