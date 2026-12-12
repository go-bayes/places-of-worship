// the release bundle composer (portal climb, l0-9): every v1 member plus
// place_changes.jsonl, files sorted and hashed, the manifest's own hash
// recomputable. `pow export verify` runs on a real release in the portal
// kit's integration tests and on hand-built bundles in pow-cli's own tests
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});

const { composePlaceChangeBundle, PLACE_CHANGES_FILE, verifyPlaceChangeBundleFiles } = await import("./placeChangeBundle.ts");
const { objectHash } = await import("./canonicalJson.ts");
const { sha256 } = await import("./sha256.ts");

test("a release bundle holds every v1 member and the released changes, hashed", () => {
  const rows = [{ change_serial: 10002, state: "released" }, { change_serial: 10001, state: "released" }];
  const built = composePlaceChangeBundle({ bundleId: "b-1", countryCode: "NZ", createdAt: 1, frozenAt: 2, rows });
  const names = built.manifest.files.map((f) => f.filename);
  assert.equal(names.length, 16);
  assert.deepEqual(names, [...names].sort());
  assert.ok(names.includes(PLACE_CHANGES_FILE));
  assert.deepEqual(built.manifest.included_place_change_serials, [10001, 10002]);
  for (const entry of built.manifest.files) {
    const file = built.files.find((f) => f.filename === entry.filename);
    assert.equal(entry.sha256, sha256(file.text));
    assert.equal(entry.byte_length, new TextEncoder().encode(file.text).length);
  }
  const { manifest_hash, ...rest } = built.manifest;
  assert.equal(manifest_hash, objectHash(rest));
  const manifestFile = built.files.find((f) => f.filename === "export_manifest.json");
  assert.deepEqual(JSON.parse(manifestFile.text), built.manifest);
  assert.equal(built.manifest.bundle_contract, "pow-export-bundle.v1");
  assert.ok(built.manifest.frozen_at);
  verifyPlaceChangeBundleFiles(built.files, built.manifestHash);
});

test("verifyPlaceChangeBundleFiles detects tampered bytes, missing or unlisted files, and manifest mismatches", () => {
  const built = composePlaceChangeBundle({ bundleId: "b-2", countryCode: "NZ", createdAt: 1, frozenAt: 2, rows: [{ change_serial: 1, state: "released" }] });
  assert.doesNotThrow(() => verifyPlaceChangeBundleFiles(built.files, built.manifestHash));

  const tamperedBytes = built.files.map((f) => (f.filename === PLACE_CHANGES_FILE ? { ...f, text: f.text.replace("released", "RELEASED") } : f));
  assert.throws(() => verifyPlaceChangeBundleFiles(tamperedBytes, built.manifestHash), /sha256 disagrees/);

  const truncated = built.files.map((f) => (f.filename === PLACE_CHANGES_FILE ? { ...f, text: f.text.slice(0, -1) } : f));
  assert.throws(() => verifyPlaceChangeBundleFiles(truncated, built.manifestHash), /byte length disagrees/);

  const missingMember = built.files.filter((f) => f.filename !== PLACE_CHANGES_FILE);
  assert.throws(() => verifyPlaceChangeBundleFiles(missingMember, built.manifestHash), /is missing/);

  const unlisted = [...built.files, { filename: "extra.txt", content_type: "text/plain", text: "surprise" }];
  assert.throws(() => verifyPlaceChangeBundleFiles(unlisted, built.manifestHash), /unlisted member/);

  assert.throws(() => verifyPlaceChangeBundleFiles(built.files, "0".repeat(64)), /manifest_hash disagrees/);
});
