// the leak guard (round 1 of the batch-review climb, p3) on synthetic
// sentinels: a Brazilian card carrying the sentinel position in every field
// the import strips is caught field by field, the stripped card passes, the
// other sources' positions pass, the excluded source is caught anywhere, and
// no finding, report or command output carries a matched value
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { EXCLUDED_SENTINEL as DERBYSHIRE, report, scanFile, scanPaths, scanText, scanValue } from "../preview/guard.mjs";
import { SENTINEL, SENTINEL_FIELDS, SENTINEL_STRINGS, bareLinkCard, sentinelCard, sentinelVariants, strippedCard } from "../preview/sentinels.mjs";

const carries = (text) => SENTINEL_STRINGS.some((s) => String(text).includes(s));

test("p3: each field of a Brazilian card carrying the sentinel is caught on its own; the stripped card passes", () => {
  assert.deepEqual(SENTINEL_FIELDS, ["location", "claims", "origin", "source_wording", "match", "excerpts", "evidence", "map_url", "street_view_url", "osm_url"]);
  for (const { field, card } of sentinelVariants()) {
    const found = scanValue(card);
    assert.ok(found.length > 0, `the sentinel in ${field} was not caught`);
    assert.ok(found.every((f) => f.where.startsWith(`$.${field}`)), `${field}: findings point at the field`);
  }
  assert.deepEqual(scanValue(strippedCard()), []);
  assert.ok(scanValue(sentinelCard()).length >= SENTINEL_FIELDS.length);
  // a map link with no number in it is still a leak on a Brazilian card
  assert.deepEqual(scanValue(bareLinkCard()).map((f) => f.kind), ["map or street link on a Brazilian card"]);
});

test("p3: a card that does not name its source is read as Brazilian when its batch is", () => {
  const card = { candidate_ref: "synthetic-br-0002", name: "x", location: { lat: 1, lon: 2 } };
  assert.deepEqual(scanValue(card), [], "outside the box and outside the context: not a finding");
  assert.ok(scanValue({ batch: { source_id: "syn-withheld-source" }, cards: [card] }, { brazilian: true }).length > 0);
  assert.ok(scanValue({ batch_id: "syn-withheld-source-batch-synthetic", policy: { coordinates_withheld: true }, card }).length > 0);
  assert.ok(scanValue({ batch_id: "syn-withheld-source-batch-synthetic", coordinates_withheld: true, card }).length > 0);
  assert.deepEqual(scanValue({ batch_id: "syn-withheld-source-batch-synthetic", card }), [], "no flag, no context: a source id decides nothing");
});

test("p3: positions of the other sources pass; the box catches a bare pair either way round", () => {
  // synthetic points in New Zealand, Vanuatu, the Bahamas, France and Mexico
  const others = [
    { source_id: "nz-powa", location: { lat: -41.2865, lon: 174.7762 }, map_url: "https://www.openstreetmap.org/?mlat=-41.2865&mlon=174.7762" },
    { source_id: "vu-woodberry", note: "-17.7404, 168.3210" },
    { source_id: "bs-nassau-research", point: [-77.3431, 25.0478] },
    { source_id: "fr-merimee", origin: "48.8530 2.3499" },
    { source_id: "mx-synthetic", location: { latitude: 19.4326, longitude: -99.1332 } },
  ];
  for (const o of others) assert.deepEqual(scanValue(o), [], o.source_id);
  assert.ok(scanText(`${SENTINEL.lat}, ${SENTINEL.lon}`).length);
  assert.ok(scanText(`${SENTINEL.lon} ${SENTINEL.lat}`).length);
  assert.ok(scanText("11°06′40″S 55°33′20″W").length, "degrees, minutes and seconds");
  assert.deepEqual(scanText("ok 12 - a3 (webkit): 123.45 ms # duration_ms 0.55"), []);
});

test("p3: the excluded source is caught in a value, a key or a text; the lead's deny list at run time too", () => {
  const before = process.env.POW_BATCH_REVIEW_DENY;
  process.env.POW_BATCH_REVIEW_DENY = "syn-denied-a, syn-denied-b";
  try {
    assert.deepEqual(scanText("importing syn-denied-b batch-01"), ["excluded source"]);
  } finally {
    if (before === undefined) delete process.env.POW_BATCH_REVIEW_DENY; else process.env.POW_BATCH_REVIEW_DENY = before;
  }
  assert.deepEqual(scanText("importing syn-denied-b batch-01"), []);
  assert.deepEqual(scanValue({ cards: [{ source_id: DERBYSHIRE }] }).map((f) => f.where), ["$.cards[0].source_id"]);
  assert.ok(scanValue({ [`${DERBYSHIRE}:1`]: true }).length);
  assert.deepEqual(scanText(`importing ${DERBYSHIRE} batch-01`), ["excluded source"]);
});

test("p3: no finding or report carries a matched value", () => {
  const found = scanValue(sentinelCard());
  assert.ok(!carries(JSON.stringify(found)));
  assert.ok(!carries(report(found).join("\n")));
});

test("p3: files: json lines, text logs and a binary store are read; the command prints places, never values", () => {
  const dir = mkdtempSync(join(tmpdir(), "leak-guard-"));
  mkdirSync(join(dir, "clean"));
  writeFileSync(join(dir, "clean", "browser-chromium.tap"), "TAP version 13\nok 1 - a1 (chromium): the batch list\n1..1\n");
  writeFileSync(join(dir, "clean", "run-summary.json"), JSON.stringify({ steps: [{ name: "browser tests", ok: true, ms: 1234.5 }] }));
  assert.equal(scanPaths([join(dir, "clean")], { sentinels: SENTINEL_STRINGS }).findings.length, 0);
  const dirty = join(dir, "dirty");
  mkdirSync(dirty);
  writeFileSync(join(dirty, "kit-main.log"), `line one\nresponse ${JSON.stringify(strippedCard())}\nresponse ${JSON.stringify({ ...strippedCard(), location: { lat: SENTINEL.lat, lon: SENTINEL.lon } })}\n`);
  writeFileSync(join(dirty, "store.bin"), Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(`x${SENTINEL_STRINGS[0]}x`)]));
  writeFileSync(join(dirty, "cards.jsonl"), `${JSON.stringify({ batch_id: "nz-powa-batch-synthetic", source_id: DERBYSHIRE })}\n`);
  const { files, findings } = scanPaths([dirty], { sentinels: SENTINEL_STRINGS });
  assert.equal(files, 3);
  const where = findings.map((f) => f.where.slice(dirty.length + 1));
  assert.ok(where.includes("kit-main.log:3"), "the log's third line");
  assert.ok(!where.some((w) => w.startsWith("kit-main.log:2")), "the stripped card's line is clean");
  assert.ok(where.includes("store.bin"));
  assert.ok(where.some((w) => w.startsWith("cards.jsonl:1")));
  assert.deepEqual(scanFile(join(dir, "clean", "browser-chromium.tap"), { sentinels: SENTINEL_STRINGS }), []);
  const guard = fileURLToPath(new URL("../preview/guard.mjs", import.meta.url));
  const bad = spawnSync(process.execPath, [guard, "scan", dirty], { encoding: "utf8" });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /leak guard: \d+ finding\(s\) in 3 file\(s\); values withheld/);
  assert.ok(!carries(bad.stdout + bad.stderr), "the guard's output carries no sentinel");
  const ok = spawnSync(process.execPath, [guard, "scan", join(dir, "clean")], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /2 file\(s\) scanned; no excluded source, no withheld coordinate, no sentinel/);
});
