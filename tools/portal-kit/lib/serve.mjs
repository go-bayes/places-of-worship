// the kit's static server: serves the repository as github pages would, with
// byte ranges (the map's tile archives need them), and rewrites the served
// copy of each text file through the local switch. it binds loopback only,
// and refuses the kit's own state and run outputs and every dot-directory
// (the test issuer's keys live in .state/).
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { gzipSync } from "node:zlib";
import { extname, join, normalize, sep } from "node:path";
import { assertLocalBackend, hostedBackendsIn, rewriteServed } from "./local-switch.mjs";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".geojson": "application/geo+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".pbf": "application/x-protobuf",
  ".pmtiles": "application/octet-stream",
  ".txt": "text/plain; charset=utf-8",
};
const REWRITE = new Set([".html", ".js", ".mjs", ".css"]);
// first-party text goes gzip-compressed, as the hosted site sends it, so
// byte budgets are read on compressed transfer
const COMPRESS = new Set([".html", ".js", ".mjs", ".css", ".json", ".geojson", ".svg", ".txt"]);
const gzipCache = new Map();

function compressed(path, body) {
  const key = `${path}:${statSync(path).mtimeMs}:${body.length}`;
  if (!gzipCache.has(key)) gzipCache.set(key, gzipSync(body, { level: 6 }));
  return gzipCache.get(key);
}

// a served path the kit never hands out: any segment that starts with a dot
// (.state/, .git/, .private/) and the kit's run outputs
export function refusedPath(relative) {
  const parts = relative.split(/[\\/]+/).filter(Boolean);
  if (parts.some((p) => p.startsWith("."))) return true;
  const joined = parts.join("/");
  return joined === "tools/portal-kit/out" || joined.startsWith("tools/portal-kit/out/");
}

export function startServer({ root, port = 8000, targets, onRequest = () => {}, routes = {} }) {
  assertLocalBackend(targets.cloud);
  assertLocalBackend(targets.site, "site");
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    // the kit's own routes (the test sign-in), never part of the served site
    if (Object.hasOwn(routes, url.pathname)) {
      routes[url.pathname](req, res, url);
      return;
    }
    let path = normalize(join(root, decodeURIComponent(url.pathname)));
    if (path !== root && !path.startsWith(root + sep)) {
      res.writeHead(403).end();
      return;
    }
    if (refusedPath(path.slice(root.length))) {
      res.writeHead(403, { "content-type": "text/plain" }).end("refused");
      onRequest({ path: url.pathname, status: 403, bytes: 0 });
      return;
    }
    if (existsSync(path) && statSync(path).isDirectory()) {
      if (!url.pathname.endsWith("/")) {
        res.writeHead(301, { location: url.pathname + "/" + url.search }).end();
        return;
      }
      path = join(path, "index.html");
    }
    // an html page at its extensionless address, as cloudflare pages serves it
    // (the preview's workos callback is sent there)
    if (!existsSync(path) && !extname(path) && existsSync(`${path}.html`)) path = `${path}.html`;
    if (!existsSync(path) || !statSync(path).isFile()) {
      res.writeHead(404, { "content-type": "text/plain" }).end("not found");
      onRequest({ path: url.pathname, status: 404, bytes: 0 });
      return;
    }
    const ext = extname(path).toLowerCase();
    const type = TYPES[ext] || "application/octet-stream";
    const headers = { "content-type": type, "cache-control": "no-store", "accept-ranges": "bytes" };
    const gzipOk = /\bgzip\b/.test(req.headers["accept-encoding"] || "") && !req.headers.range;
    const sendWhole = (body) => {
      const out = gzipOk && COMPRESS.has(ext) ? compressed(path, body) : body;
      const extra = out === body ? {} : { "content-encoding": "gzip", vary: "accept-encoding" };
      res.writeHead(200, { ...headers, ...extra, "content-length": out.length }).end(req.method === "HEAD" ? undefined : out);
      onRequest({ path: url.pathname, status: 200, bytes: out.length, encoding: extra["content-encoding"] || "identity" });
    };
    if (REWRITE.has(ext)) {
      const text = rewriteServed(readFileSync(path, "utf8"), targets);
      if (hostedBackendsIn(text).length) {
        res.writeHead(500).end("portal kit: a hosted backend survived the rewrite");
        return;
      }
      sendWhole(Buffer.from(text));
      return;
    }
    const size = statSync(path).size;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
    if (range) {
      let start = range[1] === "" ? Math.max(size - Number(range[2]), 0) : Number(range[1]);
      let end = range[1] === "" || range[2] === "" ? size - 1 : Math.min(Number(range[2]), size - 1);
      if (start > end || start >= size) {
        res.writeHead(416, { "content-range": `bytes */${size}` }).end();
        return;
      }
      res.writeHead(206, { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 });
      if (req.method === "HEAD") return res.end();
      createReadStream(path, { start, end }).pipe(res);
      onRequest({ path: url.pathname, status: 206, bytes: end - start + 1 });
      return;
    }
    if (COMPRESS.has(ext)) {
      sendWhole(readFileSync(path));
      return;
    }
    res.writeHead(200, { ...headers, "content-length": size });
    if (req.method === "HEAD") return res.end();
    createReadStream(path).pipe(res);
    onRequest({ path: url.pathname, status: 200, bytes: size });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}
