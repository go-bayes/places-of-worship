// regression check, round 5: the signed-in panel's reads for its overlay
// (apps/global/panel/panel.js, loadReleased and loadCandidates). since the
// round-5 repair the panel reads the released places a page at a time
// (apps/global/panel/paging.js, readAllPages); the candidates it still reads
// with no cursor. after the scale step has released some
// thousands of places, the read the panel makes must still answer, and hold
// every place the paged read holds. needs the kit's backend (loopback only);
// runs after release-in-pages by its name.
import assert from "node:assert/strict";
import test from "node:test";
import { KEYS_PATH } from "../lib/backend.mjs";
import { loadOrCreateKeys, mintToken } from "../lib/issuer.mjs";
import { assertLocalBackend } from "../lib/local-switch.mjs";
import { readAllPages } from "../../../apps/global/panel/paging.js";

const cloud = process.env.POW_KIT_CLOUD;
const skip = !cloud ? "no local backend (POW_KIT_CLOUD unset)" : false;
const keys = loadOrCreateKeys(KEYS_PATH);
const token = mintToken(keys, "kit-ra");

async function query(path, args) {
  assertLocalBackend(cloud);
  const t0 = performance.now();
  const res = await fetch(`${cloud}/api/query`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ path, args, format: "json" }) });
  const body = JSON.parse(await res.text());
  const ms = Math.round(performance.now() - t0);
  if (body.status === "success") return { ok: true, value: body.value, ms };
  return { ok: false, error: String(body.errorMessage ?? body.message ?? "").split("\n")[0].slice(0, 300), ms };
}
async function allPages(path) {
  const items = [];
  let cursor = null;
  for (let i = 0; i < 1000; i += 1) {
    const page = await query(path, { cursor, pageSize: 500 });
    assert.ok(page.ok, `a paged read of ${path} answers (${page.error})`);
    items.push(...(page.value.places ?? page.value.items ?? []));
    if (page.value.is_done) break;
    cursor = page.value.continue_cursor;
  }
  return items;
}

const rowsOf = (v, field) => (Array.isArray(v) ? v : (v[field] ?? v.items ?? []));
// the read the panel makes: released places through the panel's own paging
// function, candidates unpaged
async function panelRead(path, field) {
  if (path !== "placeChanges:releasedPlaces") return query(path, {});
  const t0 = performance.now();
  try {
    const rows = await readAllPages(async (_kind, p, args) => {
      const r = await query(p, args);
      if (!r.ok) throw new Error(r.error);
      return r.value;
    }, path, field);
    return { ok: true, value: { [field]: rows }, ms: Math.round(performance.now() - t0) };
  } catch (error) {
    return { ok: false, error: String(error.message), ms: Math.round(performance.now() - t0) };
  }
}
for (const [path, field] of [["placeChanges:releasedPlaces", "places"], ["placeChanges:candidates", "items"]]) {
  test(`r5 scale: the panel's read of ${path} answers with every row the paged read holds`, { skip, timeout: 600000 }, async () => {
    const paged = await allPages(path);
    const whole = await panelRead(path, field);
    console.log(`r5 scale: ${path} paged rows ${paged.length}; the panel's read ${whole.ok ? `answered ${rowsOf(whole.value, field).length} rows in ${whole.ms} ms` : `refused in ${whole.ms} ms: ${whole.error}`}`);
    assert.ok(whole.ok, `the panel's read answers at ${paged.length} rows (${whole.error})`);
    assert.equal(rowsOf(whole.value, field).length, paged.length);
  });
}
