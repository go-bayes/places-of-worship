// the basemap stand-in's answers and the chromium dns rule it adds
import assert from "node:assert/strict";
import { request } from "node:http";
import test from "node:test";
import { isMaptilerUrl, maptilerProxy, standInAnswered, stubResponse, withMaptilerResolver } from "../lib/maptiler-stub.mjs";

test("every maptiler host is matched, and no other", () => {
  for (const url of ["https://api.maptiler.com/maps/backdrop/style.json?key=k", "https://cloud.maptiler.com/", "http://maptiler.com/x", "https://a-b.api.maptiler.com/tiles/v3/1/2/3.pbf"]) assert.ok(isMaptilerUrl(url), url);
  for (const url of ["https://tiles.placemap.org/x/1/2/3", "https://notmaptiler.com/", "https://maptiler.com.example.org/", "http://localhost:8000/apps/global/"]) assert.ok(!isMaptilerUrl(url), url);
});

test("a style, its tile list, tiles, glyphs, sprites and images are answered by kind", () => {
  const style = stubResponse("https://api.maptiler.com/maps/backdrop/style.json?key=k");
  assert.equal(style.status, 200);
  const s = JSON.parse(style.body);
  assert.equal(s.version, 8);
  assert.equal(s.layers[0].type, "background");
  assert.match(s.sources.maptiler_planet.url, /^https:\/\/api\.maptiler\.com\/tiles\/v3\/tiles\.json$/);
  assert.match(s.glyphs, /^https:\/\/api\.maptiler\.com\/fonts\/\{fontstack\}\/\{range\}\.pbf$/);
  const tj = JSON.parse(stubResponse(s.sources.maptiler_planet.url).body);
  assert.deepEqual(tj.tiles, ["https://api.maptiler.com/tiles/v3/{z}/{x}/{y}.pbf"]);
  assert.match(JSON.parse(stubResponse("https://api.maptiler.com/maps/hybrid/tiles.json?key=k").body).tiles[0], /\/maps\/hybrid\/\{z\}\/\{x\}\/\{y\}\.webp$/);
  for (const [url, type] of [
    ["https://api.maptiler.com/tiles/v3/14/1/2.pbf", "application/x-protobuf"],
    ["https://api.maptiler.com/fonts/Noto%20Sans%20Regular/0-255.pbf?key=k", "application/x-protobuf"],
    ["https://api.maptiler.com/maps/streets-v2-dark/3/4/5.webp?key=k", "image/webp"],
    ["https://api.maptiler.com/tiles/satellite-v2/3/4/5.jpg?key=k", "image/jpeg"],
    ["https://api.maptiler.com/maps/backdrop/sprite" + "@2x.png", "image/png"]
  ]) {
    const out = stubResponse(url);
    assert.equal(out.status, 200, url);
    assert.equal(out.contentType, type, url);
  }
  assert.equal(stubResponse("https://api.maptiler.com/maps/backdrop/sprite.json").body, "{}");
  assert.equal(stubResponse("https://api.maptiler.com/fonts.json?key=k").status, 404);
  // each image is a real one of its type
  assert.equal(stubResponse("https://x.maptiler.com/a.png").body.subarray(1, 4).toString(), "PNG");
  assert.equal(stubResponse("https://x.maptiler.com/a.jpg").body.readUInt16BE(0), 0xffd8);
  assert.equal(stubResponse("https://x.maptiler.com/a.webp").body.subarray(8, 12).toString(), "WEBP");
});

test("chromium's dns rule gains the maptiler hosts, once", () => {
  assert.deepEqual(withMaptilerResolver([]), ["--host-resolver-rules=MAP maptiler.com ~NOTFOUND, MAP *.maptiler.com ~NOTFOUND"]);
  const joined = withMaptilerResolver(["--x", "--host-resolver-rules=MAP a.convex.cloud ~NOTFOUND"]);
  assert.deepEqual(joined, ["--x", "--host-resolver-rules=MAP a.convex.cloud ~NOTFOUND, MAP maptiler.com ~NOTFOUND, MAP *.maptiler.com ~NOTFOUND"]);
  assert.deepEqual(withMaptilerResolver(joined), joined);
});

test("the stand-in's record holds the addresses it answered, without their keys, and no other", async () => {
  const proxy = new URL(await maptilerProxy());
  const tile = "http://api.maptiler.com/tiles/v3/14/1/2.pbf";
  const status = await new Promise((resolve, reject) => {
    request({ host: proxy.hostname, port: proxy.port, path: tile + "?key=k", headers: { host: "api.maptiler.com" } }, (res) => { res.resume(); resolve(res.statusCode); }).on("error", reject).end();
  });
  assert.equal(status, 200);
  assert.ok(standInAnswered(tile));
  assert.ok(standInAnswered(tile + "?key=other"));
  assert.ok(!standInAnswered("http://api.maptiler.com/tiles/v3/14/1/3.pbf"));
});
