"""End-to-end check that the materialiser writes every file a frozen manifest declares.

The committed fixtures (schemas/fixtures/pow-export-bundle.v2, and the last v1
bundle in schemas/fixtures/pow-export-bundle.v1) are the byte-exact output of
the real TypeScript freeze; this test folds it back into the shape
`exports:getExportBundle` returns, materialises it, and checks the written
directory against the frozen manifest. The Rust side of the same path
(materialise, then `pow export verify`) lives in crates/pow-cli/src/export.rs.
"""

from __future__ import annotations

import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import materialise_convex_export as materialiser  # noqa: E402


REPO_ROOT = Path(__file__).resolve().parents[1]
FIXTURE_ROOT = REPO_ROOT / "schemas" / "fixtures"


# Fold a materialised fixture directory back into the action's result shape:
# one `files.<key>` string per declared file, with the manifest verbatim.
def action_bundle_from_directory(directory: Path) -> dict[str, object]:
    manifest_text = (directory / "export_manifest.json").read_text(encoding="utf-8")
    manifest = json.loads(manifest_text)
    files: dict[str, str] = {"export_manifest_json": manifest_text}
    for entry in manifest["files"]:
        filename = entry["filename"]
        if filename == "export_manifest.json":
            continue
        files[filename.replace(".", "_")] = (directory / filename).read_text(encoding="utf-8")
    return {
        "export_manifest": manifest,
        "files": files,
        "disposition": {"status": "frozen", "stored_bytes": True, "verified": True, "processing_allowed": True},
    }


class MaterialiseFixtureTest(unittest.TestCase):
    # the v2 fixture; the subclass below runs every test on the v1 fixture
    contract = "pow-export-bundle.v2"

    @property
    def fixture_dir(self) -> Path:
        return FIXTURE_ROOT / self.contract

    def test_every_declared_file_is_written_byte_for_byte(self) -> None:
        fixture_dir = self.fixture_dir
        bundle = action_bundle_from_directory(fixture_dir)
        self.assertEqual(bundle["export_manifest"]["bundle_contract"], self.contract)
        manifest = bundle["export_manifest"]
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "bundle"
            summary = materialiser.materialise(bundle, out)

            # the manifest lists every file but itself
            declared = {entry["filename"] for entry in manifest["files"]}
            written = {path.name for path in out.iterdir()}
            self.assertEqual(written, declared | {"export_manifest.json", "SHA256SUMS"})

            for entry in manifest["files"]:
                payload = (out / entry["filename"]).read_bytes()
                self.assertEqual(hashlib.sha256(payload).hexdigest(), entry["sha256"], entry["filename"])
                self.assertEqual(len(payload), entry["byte_length"], entry["filename"])
            self.assertEqual(
                (out / "export_manifest.json").read_bytes(),
                (fixture_dir / "export_manifest.json").read_bytes(),
            )
            sums = (out / "SHA256SUMS").read_text(encoding="utf-8").splitlines()
            self.assertEqual(len(sums), len(declared) + 1)
            self.assertEqual({entry["filename"] for entry in summary["files"]}, declared | {"export_manifest.json"})

    def test_a_bundle_missing_a_declared_file_is_refused_before_anything_is_signed(self) -> None:
        bundle = action_bundle_from_directory(self.fixture_dir)
        del bundle["files"]["derived_target_year_functions_jsonl"]
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "bundle"
            with self.assertRaisesRegex(ValueError, "derived_target_year_functions.jsonl"):
                materialiser.materialise(bundle, out)
            self.assertFalse((out / "SHA256SUMS").exists())
            self.assertFalse((out / "export_manifest.json").exists())

    def test_the_materialiser_maps_every_key_the_freeze_emits(self) -> None:
        manifest = json.loads((self.fixture_dir / "export_manifest.json").read_text(encoding="utf-8"))
        declared = {entry["filename"] for entry in manifest["files"]} - {"export_manifest.json"}
        mapped = set(materialiser.FILE_KEYS.values()) | set(materialiser.OPTIONAL_FILE_KEYS.values())
        self.assertEqual(declared - mapped, set())


class MaterialiseV1FixtureTest(MaterialiseFixtureTest):
    contract = "pow-export-bundle.v1"


class MaterialiseContractTest(unittest.TestCase):
    def test_a_v2_bundle_missing_a_place_file_is_refused(self) -> None:
        bundle = action_bundle_from_directory(FIXTURE_ROOT / "pow-export-bundle.v2")
        del bundle["files"]["place_year_states_jsonl"]
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError, "place_year_states.jsonl"):
                materialiser.materialise(bundle, Path(tmp) / "bundle")

    def test_a_v1_bundle_served_with_empty_v2_keys_writes_only_its_declared_files(self) -> None:
        bundle = action_bundle_from_directory(FIXTURE_ROOT / "pow-export-bundle.v1")
        for key in ("place_year_states_jsonl", "community_use_links_jsonl", "place_links_jsonl", "place_registry_jsonl"):
            bundle["files"][key] = ""
        declared = {entry["filename"] for entry in bundle["export_manifest"]["files"]}
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "bundle"
            summary = materialiser.materialise(bundle, out)
            written = {path.name for path in out.iterdir()} - {"SHA256SUMS"}
            self.assertEqual(written, declared | {"export_manifest.json"})
            self.assertFalse((out / "place_registry.jsonl").exists())
            self.assertEqual({entry["filename"] for entry in summary["files"]}, declared | {"export_manifest.json"})

    def test_an_unknown_bundle_contract_is_refused(self) -> None:
        bundle = action_bundle_from_directory(FIXTURE_ROOT / "pow-export-bundle.v2")
        manifest = json.loads(bundle["files"]["export_manifest_json"])
        manifest["bundle_contract"] = "pow-export-bundle.v9"
        bundle["files"]["export_manifest_json"] = json.dumps(manifest)
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError, "pow-export-bundle.v9"):
                materialiser.materialise(bundle, Path(tmp) / "bundle")


if __name__ == "__main__":
    unittest.main()
