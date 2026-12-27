// the kit's stand-in for the basemap host. no browser the kit starts may
// reach maptiler (any *.maptiler.com host): every request to it is answered
// here, on the machine, with a minimal stand-in of the same kind. a style is
// a plain valid style (a background, empty vector layers, glyphs and sprite
// at this stand-in), a tile list points back here, a vector tile, a glyph
// range and a font are empty, a raster tile is a one-pixel image of its own
// type, a sprite sheet is empty, and anything else is a 404.
//
// importing this module installs it for the whole process:
//   - every browser context gets the stand-in as its first route, and a
//     route the test adds later (on the context or a page) never sees a
//     maptiler request: the request falls back to the stand-in. unrouteAll
//     puts the stand-in back;
//   - chromium launches gain a dns rule that resolves no maptiler host, as a
//     backstop (chromium's routes also see the service worker's requests);
//   - webkit contexts go through a loopback proxy that answers every
//     maptiler host from the same stand-in (over tls with a throwaway
//     certificate, so those contexts ignore certificate errors) and passes
//     the rest through: webkit's routes do not see a request once a service
//     worker controls the page, and its launch takes no dns rule.
// maptilerStats() counts what the stand-in answered (on a route or at the
// proxy); the proxy never opens a connection to a maptiler host.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import { chromium } from "playwright";
import { PLACE_HOST, servePlaceTile } from "./place-tile.mjs";

// explicitly opted-in local trials only. ordinary kit runs keep their real place tiles.
const localPlaces = process.env.POW_KIT_PLACE_FIXTURE === "1";
const placeTile = url => url.hostname === PLACE_HOST;

export const MAPTILER = /^https?:\/\/([a-z0-9-]+\.)*maptiler\.com(:\d+)?(\/|$)/i;
export const MAPTILER_HOST = /(^|\.)maptiler\.com\.?$/i;
export const MAPTILER_RESOLVER = "MAP maptiler.com ~NOTFOUND, MAP *.maptiler.com ~NOTFOUND";
export const isMaptilerUrl = (url) => MAPTILER.test(String(url));

const BASE = "https://api.maptiler.com";
// every answer carries the stand-in's mark, so a test can tell it from the host's
export const STAND_IN_HEADER = "x-portal-kit-stand-in";
const HEADERS = { "access-control-allow-origin": "*", [STAND_IN_HEADER]: "1" };
// one-pixel images in the stand-in's neutral tone
const IMAGES = {
  png: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAMAAAAoyzS7AAAAA1BMVEXZ1s/5m47dAAAACklEQVQI12NgAAAAAgAB4iG8MwAAAABJRU5ErkJggg==", "base64"),
  jpg: Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAgP/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwC5gJE//9k=", "base64"),
  webp: Buffer.from("UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAdQ62b3uf+BiOh/AAA=", "base64")
};
const IMAGE_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

const stats = { served: 0, viaProxy: 0, kinds: {}, refused: [] };
const fulfilled = new WeakSet();
const answered = new Set();
const bare = (href) => String(href).split("?")[0];

// what the stand-in answered, and what the proxy refused (each a request
// that tried to leave the machine)
export function maptilerStats() {
  return { served: stats.served, viaProxy: stats.viaProxy, kinds: { ...stats.kinds }, refused: [...stats.refused] };
}
// whether the stand-in answered this request
export const servedByStub = (request) => fulfilled.has(request);
// whether the stand-in has answered this address, on a route or at the proxy:
// what is left to ask of a request whose page closed before its response could
// be read
export const standInAnswered = (url) => answered.has(bare(url));

// a style as the map expects one: the planet source of the basemap's own
// styles, a background in a neutral tone and empty layers over it
function style(id) {
  return {
    version: 8,
    name: "portal kit basemap stand-in (" + id + ")",
    sources: { maptiler_planet: { type: "vector", url: BASE + "/tiles/v3/tiles.json" } },
    glyphs: BASE + "/fonts/{fontstack}/{range}.pbf",
    sprite: BASE + "/maps/" + id + "/sprite",
    layers: [
      { id: "Background", type: "background", paint: { "background-color": "#e8e6e1" } },
      { id: "Water", type: "fill", source: "maptiler_planet", "source-layer": "water", paint: { "fill-color": "#cbd5da" } },
      { id: "Road", type: "line", source: "maptiler_planet", "source-layer": "transportation", paint: { "line-color": "#ffffff" } },
      { id: "Place labels", type: "symbol", source: "maptiler_planet", "source-layer": "place", layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 12 }, paint: { "text-color": "#5a5a5a" } }
    ]
  };
}

function tileJson(path) {
  const map = path.match(/^\/maps\/([^/]+)\/(?:\d+\/)?tiles\.json$/);
  if (map) return { tilejson: "2.2.0", name: map[1], tiles: [BASE + "/maps/" + map[1] + "/{z}/{x}/{y}.webp"], minzoom: 0, maxzoom: 20, tileSize: 512 };
  const set = (path.match(/^\/tiles\/([^/]+)\/tiles\.json$/) || [])[1] || "v3";
  if (/satellite/.test(set)) return { tilejson: "2.2.0", name: set, tiles: [BASE + "/tiles/" + set + "/{z}/{x}/{y}.jpg"], minzoom: 0, maxzoom: 20, tileSize: 256 };
  if (/terrain|dem/.test(set)) return { tilejson: "2.2.0", name: set, tiles: [BASE + "/tiles/" + set + "/{z}/{x}/{y}.png"], minzoom: 0, maxzoom: 12, tileSize: 256, encoding: "mapbox" };
  return {
    tilejson: "2.2.0",
    name: set,
    tiles: [BASE + "/tiles/" + set + "/{z}/{x}/{y}.pbf"],
    minzoom: 0,
    maxzoom: 14,
    attribution: "portal kit basemap stand-in",
    vector_layers: ["water", "transportation", "place"].map((id) => ({ id, fields: {} }))
  };
}

// the stand-in's answer for one address: { status, contentType, body, kind }
export function stubResponse(href) {
  const url = new URL(href);
  const path = decodeURIComponent(url.pathname);
  const json = (kind, value) => ({ status: 200, contentType: "application/json; charset=utf-8", body: JSON.stringify(value), kind });
  if (/\/style\.json$/.test(path)) return json("style", style((path.match(/^\/maps\/([^/]+)\//) || [])[1] || "backdrop"));
  if (/\/tiles\.json$/.test(path)) return json("tilejson", tileJson(path));
  if (/^\/fonts\/.+\.pbf$/.test(path)) return { status: 200, contentType: "application/x-protobuf", body: Buffer.alloc(0), kind: "glyphs" };
  if (/\.(pbf|mvt)$/.test(path) || /^\/tiles\/[^/]+\/\d+\/\d+\/\d+$/.test(path)) return { status: 200, contentType: "application/x-protobuf", body: Buffer.alloc(0), kind: "vector tile" };
  if (/\/sprite(@2x)?\.json$/.test(path)) return json("sprite", {});
  const image = path.match(/\.(png|jpe?g|webp)$/i);
  if (image) {
    const ext = image[1].toLowerCase() === "jpeg" ? "jpg" : image[1].toLowerCase();
    return { status: 200, contentType: IMAGE_TYPES[ext], body: IMAGES[ext], kind: /sprite/.test(path) ? "sprite" : "raster tile" };
  }
  return { status: 404, contentType: "text/plain; charset=utf-8", body: "not in the portal kit's basemap stand-in", kind: "other" };
}

const STUB = Symbol("maptiler stand-in");
function count(out, href) {
  answered.add(bare(new URL(href).href));
  stats.served += 1;
  stats.kinds[out.kind] = (stats.kinds[out.kind] || 0) + 1;
}
async function answer(route) {
  const request = route.request();
  const out = stubResponse(request.url());
  count(out, request.url());
  fulfilled.add(request);
  return route.fulfill({ status: out.status, contentType: out.contentType, headers: HEADERS, body: out.body });
}
answer[STUB] = true;

const originals = new WeakMap();
const original = (proto, name) => originals.get(proto)?.[name] || proto[name];

// the stand-in as a context's first route (so every later route is tried
// before it, and falls back to it for a maptiler request)
// A selected point can open a panorama even in a test using a raw context.
const panorama = (url) => url.hostname === "www.google.com" && url.pathname === "/maps/embed/v1/streetview";
const offlineView = (route) => route.fulfill({ contentType: "text/html", body: "Street View (local test)" });
export async function installMaptilerStub(context) {
  const proto = Object.getPrototypeOf(context);
  patchRoutes(proto);
  await original(proto, "route").call(context, panorama, offlineView);
  if (localPlaces) await original(proto, "route").call(context, placeTile, servePlaceTile);
  await original(proto, "route").call(context, MAPTILER, answer);
  return context;
}

// a test's own handler never sees a maptiler request: it falls back to the
// stand-in (page routes fall back to the context's)
const guarded = new WeakMap();
function guard(handler) {
  if (typeof handler !== "function" || handler[STUB]) return handler;
  let wrapped = guarded.get(handler);
  if (!wrapped) {
    wrapped = function (route, request) {
      if (isMaptilerUrl(route.request().url()) || (localPlaces && placeTile(new URL(route.request().url())))) return route.fallback();
      return handler.call(this, route, request);
    };
    guarded.set(handler, wrapped);
  }
  return wrapped;
}
function patchRoutes(proto, { context = true } = {}) {
  if (originals.has(proto)) return;
  const saved = { route: proto.route, unroute: proto.unroute, unrouteAll: proto.unrouteAll, newPage: proto.newPage };
  originals.set(proto, saved);
  proto.route = function (url, handler, options) {
    return saved.route.call(this, url, guard(handler), options);
  };
  proto.unroute = function (url, handler) {
    return saved.unroute.call(this, url, handler ? guarded.get(handler) || handler : handler);
  };
  if (context && typeof saved.unrouteAll === "function") {
    // clearing a context's routes puts the stand-in back
    proto.unrouteAll = async function (options) {
      await saved.unrouteAll.call(this, options);
      await saved.route.call(this, panorama, offlineView);
      if (localPlaces) await saved.route.call(this, placeTile, servePlaceTile);
      await saved.route.call(this, MAPTILER, answer);
    };
  }
  if (context && typeof saved.newPage === "function") {
    proto.newPage = async function (...args) {
      const page = await saved.newPage.apply(this, args);
      patchRoutes(Object.getPrototypeOf(page), { context: false });
      return page;
    };
  }
}

// a throwaway certificate for the maptiler hosts, made once per process
let certificate = null;
function maptilerCertificate() {
  if (certificate) return certificate;
  const dir = mkdtempSync(join(tmpdir(), "pow-kit-maptiler-"));
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=api.maptiler.com", "-addext", "subjectAltName=DNS:maptiler.com,DNS:*.maptiler.com", "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem")], { stdio: "ignore" });
    certificate = { key: readFileSync(join(dir, "key.pem")), cert: readFileSync(join(dir, "cert.pem")) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return certificate;
}

// the stand-in served over http, for the proxy's maptiler connections
const standIn = createServer((req, res) => {
  // a plain http request reaches a proxy with its whole address
  const href = new URL(req.url, "https://" + (req.headers.host || "api.maptiler.com")).href;
  const out = stubResponse(href);
  count(out, href);
  stats.viaProxy += 1;
  res.writeHead(out.status, { ...HEADERS, "content-type": out.contentType, "content-length": Buffer.byteLength(out.body) });
  res.end(out.body);
});

// the loopback proxy for webkit contexts: answers every maptiler host from
// the stand-in and passes everything else through unchanged
let proxy = null;
export function maptilerProxy() {
  if (proxy) return proxy;
  proxy = new Promise((resolve, reject) => {
    const refuse = (href) => stats.refused.push(String(href).split("?")[0]);
    const server = createServer((req, res) => {
      let target;
      try {
        target = new URL(req.url);
      } catch {
        res.writeHead(400).end();
        return;
      }
      if (MAPTILER_HOST.test(target.hostname)) {
        standIn.emit("request", req, res);
        return;
      }
      const headers = { ...req.headers };
      delete headers["proxy-connection"];
      const up = httpRequest({ host: target.hostname, port: target.port || 80, method: req.method, path: target.pathname + target.search, headers }, (r) => {
        res.writeHead(r.statusCode || 502, r.headers);
        r.pipe(res);
      });
      up.on("error", () => {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
      req.pipe(up);
    });
    const tunnel = (host, port, socket, head, preface) => {
      const up = connect(port, host, () => {
        if (preface) socket.write(preface);
        if (head && head.length) up.write(head);
        up.pipe(socket);
        socket.pipe(up);
      });
      up.on("error", () => socket.destroy());
      socket.on("error", () => up.destroy());
    };
    server.on("connect", (req, socket, head) => {
      const at = String(req.url).lastIndexOf(":");
      const host = String(req.url).slice(0, at).replace(/^\[|\]$/g, "");
      const port = Number(String(req.url).slice(at + 1)) || 443;
      if (MAPTILER_HOST.test(host)) {
        // the stand-in answers inside the tunnel; nothing leaves
        socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head && head.length) socket.unshift(head);
        const secure = new TLSSocket(socket, { isServer: true, ...maptilerCertificate() });
        secure.on("error", () => socket.destroy());
        standIn.emit("connection", secure);
        return;
      }
      tunnel(host, port, socket, head, "HTTP/1.1 200 Connection Established\r\n\r\n");
    });
    // a websocket asked of the proxy in absolute form: the request passed on
    server.on("upgrade", (req, socket, head) => {
      let target;
      try {
        target = new URL(req.url);
      } catch {
        socket.destroy();
        return;
      }
      if (MAPTILER_HOST.test(target.hostname)) {
        refuse(target.href);
        socket.destroy();
        return;
      }
      const lines = [req.method + " " + target.pathname + target.search + " HTTP/1.1"];
      for (let i = 0; i < req.rawHeaders.length; i += 2) if (!/^proxy-/i.test(req.rawHeaders[i])) lines.push(req.rawHeaders[i] + ": " + req.rawHeaders[i + 1]);
      const up = connect(Number(target.port) || 80, target.hostname, () => {
        up.write(lines.join("\r\n") + "\r\n\r\n");
        if (head && head.length) up.write(head);
        up.pipe(socket);
        socket.pipe(up);
      });
      up.on("error", () => socket.destroy());
      socket.on("error", () => up.destroy());
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.unref();
      resolve("http://127.0.0.1:" + server.address().port);
    });
  });
  return proxy;
}

// chromium's dns rule, joined to a rule the caller already gives
export function withMaptilerResolver(args = []) {
  const i = args.findIndex((a) => a.startsWith("--host-resolver-rules="));
  if (i < 0) return [...args, "--host-resolver-rules=" + MAPTILER_RESOLVER];
  if (/maptiler/.test(args[i])) return args;
  const out = [...args];
  out[i] = args[i] + ", " + MAPTILER_RESOLVER;
  return out;
}

function patchBrowser(browser) {
  const proto = Object.getPrototypeOf(browser);
  if (originals.has(proto)) return browser;
  const saved = { newContext: proto.newContext };
  originals.set(proto, saved);
  proto.newContext = async function (options = {}) {
    const opts = { ...options };
    // the offline tile is served by a context route. webkit service workers
    // can send tile requests outside that route, leaving the map with no data.
    if (localPlaces && this.browserType().name() === "webkit") opts.serviceWorkers ??= "block";
    if (this.browserType().name() === "webkit" && !opts.proxy) {
      // webkit can reuse the site's proxy connection for a different local
      // port. the kit's site and anonymous backend must keep distinct origins.
      opts.proxy = { server: await maptilerProxy(), bypass: "localhost,127.0.0.1" };
      opts.ignoreHTTPSErrors = true;
    }
    return installMaptilerStub(await saved.newContext.call(this, opts));
  };
  return browser;
}

// every launch through playwright's browser types (chromium, webkit and
// firefox share one) in this process
{
  const proto = Object.getPrototypeOf(chromium);
  if (!proto.launch[STUB]) {
    const launch = proto.launch;
    proto.launch = async function (options = {}) {
      const opts = this.name() === "chromium" ? { ...options, args: withMaptilerResolver(options.args || []) } : options;
      return patchBrowser(await launch.call(this, opts));
    };
    proto.launch[STUB] = true;
  }
}
