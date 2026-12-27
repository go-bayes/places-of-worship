// verify the optional point stays on its own host and in the correct grid cell.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { servePlaceTile, tileBody } from "../lib/place-tile.mjs";

const base = "https://tiles.placemap.org/places-v2-20260901-grid/";
const name = "Wellington Cathedral of Saint Paul";

test("the Wellington test card appears only in the tile covering the test camera", () => {
  for (const [z, x, y] of [[7,126,80], [12,4036,2564], [16,64585,41032], [18,258342,164128]]) {
    const body = tileBody(base + [z,x,y].join("/"));
    assert.ok(body.includes(name));
    assert.ok(body.includes("places"));
    for (const [i,j] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      assert.equal(tileBody(base + [z,x+i,y+j].join("/")).length, 0);
    }
  }
  assert.throws(() => tileBody("https://tiles.placemap.org.invalid/16/64585/41032"), /host/);
  assert.equal(tileBody(base.replace("-grid", "-possible") + "16/64585/41032").length, 0);
  assert.equal(tileBody(base + "16/64585/41032/more").length, 0);
});

test("a local tile is labelled and delivered with cross-origin access", async () => {
  const reply = await servePlaceTile({
    request: () => ({url: () => base + "16/64585/41032"}),
    fulfill: value => value,
  });
  assert.equal(reply.status, 200);
  assert.equal(reply.headers["access-control-allow-origin"], "*");
  assert.equal(reply.headers["x-portal-kit-place"], "fixture");
  assert.ok(reply.body.includes(name));
});

test("only an opted-in context keeps the fixture when later routes are registered or cleared", () => {
  // use a fresh module instance per mode because the route guard patches prototypes.
  const moduleUrl = new URL("../lib/maptiler-stub.mjs", import.meta.url).href;
  for (const mode of ["", "1"]) {
    const script = [
      'import {installMaptilerStub} from ' + JSON.stringify(moduleUrl) + ';',
      'import assert from "node:assert/strict";',
      'class C { routes=[]; route(url,fn){this.routes.push([url,fn])} unrouteAll(){this.routes=[]} }',
      'const ctx = await installMaptilerStub(new C());',
      'const url = new URL(' + JSON.stringify(base + "16/64585/41032") + ');',
      'const active = process.env.POW_KIT_PLACE_FIXTURE === "1";',
      'for (let i=0;i<2;i++) {',
      '  const found = ctx.routes.filter(([match])=>typeof match === "function" && match(url));',
      '  assert.equal(found.length, Number(active));',
      '  await ctx.route(/tiles/, () => "normal");',
      '  const answer = await ctx.routes.at(-1)[1]({request:()=>({url:()=>url.href}),fallback:()=>"local"});',
      '  assert.equal(answer,active ? "local" : "normal");',
      '  await ctx.unrouteAll();',
      '}',
    ].join("\n");
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
      env: { ...process.env, POW_KIT_PLACE_FIXTURE: mode }, timeout: 20000, encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
  }
});
