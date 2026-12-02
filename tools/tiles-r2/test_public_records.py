"""the public tile records carry no build-machine identity or private path:
manifests, validation reports, the README, the build scripts and the
changelog name locations by placeholder (build-cache, <work>, <archive>),
and the build scripts write them that way in the first place.

Host names are not written here: set PUBLIC_BOUNDARY_PATTERNS_FILE to a file of
patterns (one regular expression per line, kept outside the repository) to check
for them too."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_tiles_v2 as tiles  # noqa: E402
from scrub_build_records import LEAK  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
RECORDS = [
    REPO / "CHANGELOG.md",
    REPO / "tools/tiles-r2/README.md",
    *sorted((REPO / "tools/tiles-r2").glob("*.py")),
    *sorted((REPO / "tools/tiles-r2").glob("*.sh")),
    *sorted((REPO / "tools/tiles-r2/manifests").glob("*")),
]
# the scrub script and this test name the patterns they look for
EXEMPT = {REPO / "tools/tiles-r2/scrub_build_records.py", Path(__file__).resolve()}


class PublicRecordsTest(unittest.TestCase):
    def test_no_private_strings(self):
        leaks = []
        for path in RECORDS:
            if path in EXEMPT or not path.is_file():
                continue
            for i, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
                if LEAK.search(line):
                    leaks.append(f"{path.relative_to(REPO)}:{i}")
        self.assertEqual(leaks, [], "run tools/tiles-r2/scrub_build_records.py")

    def test_manifest_uris_are_placeholders_or_r2(self):
        for path in sorted((REPO / "tools/tiles-r2/manifests").glob("*.manifest.json")):
            doc = json.loads(path.read_text(encoding="utf-8"))
            for f in doc.get("durable_files", []):
                uri = f.get("uri", "")
                self.assertTrue(uri.startswith(("build-cache:", "r2://pow-tiles/")), f"{path.name}: {uri}")


class BuildWritesPlaceholdersTest(unittest.TestCase):
    """the build scripts never write a host name or an absolute local path into a record"""

    def test_cache_uri_is_the_file_name_only(self):
        self.assertEqual(tiles._cache_uri(Path("/Users/someone/build/out/a.pmtiles")), "build-cache:a.pmtiles")
        self.assertEqual(tiles._cache_uri("/home/operator/b.mbtiles"), "build-cache:b.mbtiles")

    def test_uri_name_keeps_the_manifest_identity(self):
        # the identity hashes the file name, so the placeholder form gives the same id as the older forms
        for uri in ("build-cache:a.pmtiles", "r2://pow-tiles/a.pmtiles", "buildhost:/Users/someone/w/out/a.pmtiles"):
            self.assertEqual(tiles._uri_name(uri), "a.pmtiles")

    def test_public_paths_replaces_roots_and_reduces_other_paths(self):
        work = "/Users/someone/tiles-build/work"
        out = tiles._public_paths(
            {"cmd": [f"tippecanoe -o {work}/tmp/a.mbtiles /home/operator/in.ndjson " "~" "/cache/b.json"],
             "url": "https://example.org/home/page/", "n": 3},
            [(work, "<work>")])
        self.assertEqual(out["cmd"], ["tippecanoe -o <work>/tmp/a.mbtiles <local>/in.ndjson <local>/b.json"])
        self.assertEqual(out["url"], "https://example.org/home/page/")
        self.assertEqual(out["n"], 3)

    def test_public_paths_ignores_relative_roots(self):
        # a bare --source file name has "." as its parent: no dot in the record may change
        record = {"uri": "build-cache:a.pmtiles", "schema": "../../../schemas/data-manifest.schema.json",
                  "cmd": "tippecanoe -o out/a.pmtiles places.mbtiles"}
        self.assertEqual(tiles._public_paths(record, [(Path("places.mbtiles").parent, "<source-dir>"),
                                                      (Path("work"), "<work>")]),
                         {**record, "cmd": "tippecanoe -o out/a.pmtiles places.mbtiles"})

    def test_public_paths_matches_whole_components(self):
        roots = [("/srv/build/work", "<work>")]
        out = tiles._public_paths(["/srv/build/work/x.json", "/srv/build/work2/y.json", "/srv/build/work+old/z.json",
                                   "/srv/build/work.old/q.json"], roots)
        self.assertEqual(out, ["<work>/x.json", "<local>/y.json", "<local>/z.json", "<local>/q.json"])

    def test_public_args_redacts_each_argument_whole(self):
        roots = [("/srv/build/work", "<work>")]
        args = ["tippecanoe", "-o", "/srv/build/work/out/a b.pmtiles", "/srv/build/work two/in put.ndjson",
                "--temporary-directory", "/srv/build/work", "-l", "places"]
        self.assertEqual(tiles._public_args(args, roots),
                         ["tippecanoe", "-o", "<work>/out/a b.pmtiles", "<local>/in put.ndjson",
                          "--temporary-directory", "<work>", "-l", "places"])

    def test_relative_work_root_is_redacted(self):
        args = ["tippecanoe", "-o", "../builds/work/out/a.pmtiles", "--temporary-directory", "../builds/work/tmp"]
        self.assertEqual(tiles._public_args(args, [(Path("../builds/work"), "<work>")]),
                         ["tippecanoe", "-o", "<work>/out/a.pmtiles", "--temporary-directory", "<work>/tmp"])

    def test_relative_roots_never_rewrite_public_references(self):
        # a --work of tools/tiles-r2 must leave repository references and URLs alone
        roots = [(Path("tools/tiles-r2"), "<work>"), (Path("/srv/build/work"), "<work>")]
        refs = ["tools/tiles-r2/build_tiles_v2.py", "../../../schemas/data-manifest.schema.json",
                "https://example.org/srv/build/work/page", "see tools/tiles-r2/manifests/x.md"]
        self.assertEqual(tiles._public_paths(refs, roots), refs)

    def test_tiles_v2_manifest_carries_no_host_or_path(self):
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp) / "work"
            (work / "out").mkdir(parents=True)
            src = Path(tmp) / "source" / "places.mbtiles"
            src.parent.mkdir()
            src.write_bytes(b"source")
            ov = work / "out" / f"places-overview-v2-{tiles.SNAPSHOT}.pmtiles"
            ra = work / "out" / f"ra-dots-nz-{tiles.SNAPSHOT}.pmtiles"
            ov.write_bytes(b"overview")
            ra.write_bytes(b"ra dots")
            (work / "input-stats.json").write_text(json.dumps({
                "total": 2, "country_routing": "country_code", "name_en_features": 0,
                "name_en_note": "none", "no_valid_country_code_count": 0}))
            (work / "extract-report.json").write_text(json.dumps({
                "zoom": 14, "source": {"path": str(src), "sha256": "0" * 64, "bytes": 6, "metadata": {
                    "name": "places", "description": "private-notes", "format": "pbf",
                    "generator_options": f"tippecanoe -o {src} ../private-scratch/all.ndjson"}},
                "features_in_tile_proper": 2, "edge_points_added": 0, "unique": 2, "features_without_osm_key": 0,
                "osm_keys_occurring_more_than_once": 0}))
            (work / "build-info.json").write_text(json.dumps({
                "tippecanoe": "tippecanoe v2.79.0",
                # an older build-info.json: commands flattened to text, with a relative private path
                "commands": {ov.name: [f"tile-join -o {ov} {work}/overview-parts/z0.pmtiles"],
                             ra.name: f"tippecanoe -o {ra} --temporary-directory ../private-scratch/tmp/nz {work}/country-ndjson/nz.ndjson"}}))
            (work / "validation-report.json").write_text(json.dumps({
                "status": "passed", "ra_dots": [{"file": ra.name, "expected": 1}],
                "ra_dots_summary": {"points_expected": 1}, "warnings": [f"checked {work}/out"], "criteria_not_met": []}))
            dest = Path(tmp) / "manifests"
            tiles.cmd_manifest(SimpleNamespace(
                work=str(work), audit_zoom=None, supersedes=None, created_by="test", git_commit=None,
                schema=None, manifest_dir=str(dest)))
            written = sorted(dest.iterdir())
            self.assertEqual(len(written), 3)
            for path in written:
                text = path.read_text(encoding="utf-8")
                self.assertNotIn(tmp, text, path.name)
                self.assertNotIn(str(Path(tmp).resolve()), text, path.name)
                for i, line in enumerate(text.splitlines(), 1):
                    self.assertIsNone(LEAK.search(line), f"{path.name}:{i}")
            manifest = json.loads(next(p for p in written if p.name.endswith(".manifest.json")).read_text())
            self.assertEqual(sorted(f["uri"] for f in manifest["durable_files"]),
                             [f"build-cache:{ov.name}", f"build-cache:{ra.name}"])
            self.assertEqual(manifest["source"]["local_cache_hint"], "build-cache:places.mbtiles")
            for path in written:
                text = path.read_text(encoding="utf-8")
                self.assertNotIn("private-scratch", text, path.name)
                self.assertNotIn("private-notes", text, path.name)
            self.assertIn('\\"format\\": \\"pbf\\"', json.dumps(manifest["source"]["citation"]))

    def test_regenerated_commands_match_the_committed_manifest(self):
        # the manifest regenerates each output's commands; for the committed build they read as recorded
        doc = json.loads((REPO / "tools/tiles-r2/manifests/tiles-v2-20260722-0ce3c532af1e.manifest.json").read_text())
        for f in doc["durable_files"]:
            name = tiles._uri_name(f["uri"])
            self.assertIn(tiles._output_commands(name) + " ", f["notes"], name)

    def test_regenerated_places_commands_match_the_committed_manifest(self):
        import build_places_v2 as places
        doc = json.loads((REPO / "tools/tiles-r2/manifests/places-v2-20260722.manifest.json").read_text())
        cmds = places._build_commands(SimpleNamespace(snapshot="20260722"))
        notes = doc["durable_files"][0]["notes"]
        for key in ("z6", "z7", "copy", "convert"):
            self.assertIn(cmds[key], notes, key)

    def test_metadata_keeps_only_allowlisted_fields(self):
        meta = {"name": "x", "description": "x", "attribution": "x", "custom": "x", "format": "pbf", "minzoom": "0",
                "generator": "tippecanoe v2.79.0", "generator_options": "tippecanoe -o ../private-scratch/a.mbtiles",
                "tippecanoe_decisions": '{"basezoom":18,"note":"x"}',
                "json": json.dumps({"vector_layers": [{"id": "places", "description": "x", "fields": {"a": "String"}}],
                                    "extra": "x", "tilestats": {"layerCount": 1, "layers": [{"layer": "places", "count": 1,
                                    "attributes": [{"attribute": "a", "count": 1, "type": "string", "values": ["x"],
                                                    "min": "x"}]}]}})}
        out = tiles._public_metadata(meta)
        self.assertEqual(sorted(out), ["format", "generator", "json", "minzoom", "tippecanoe_decisions"])
        self.assertEqual(out["tippecanoe_decisions"], '{"basezoom":18}')
        self.assertNotIn('"x"', out["json"])
        self.assertEqual(tiles._public_metadata(out), out)
        self.assertNotIn("generator", tiles._public_metadata({"generator": "tool /private/path"}))

    def test_metadata_drops_names_that_are_not_identifiers(self):
        path = "/srv/build/private-scratch/in.ndjson"
        meta = {"json": json.dumps({
            "vector_layers": [{"id": path, "fields": {path: "String", "name": "String", "b": "x /srv/y"}}],
            "tilestats": {"layerCount": 1, "layers": [{"layer": path, "count": 1, "geometry": path,
                          "attributes": [{"attribute": path, "count": 1, "type": "string"},
                                         {"attribute": "name", "count": 1, "type": path}]}]}})}
        out = tiles._public_metadata(meta)
        self.assertNotIn("/srv", out["json"])
        doc = json.loads(out["json"])
        self.assertEqual(doc["vector_layers"], [{"fields": {"name": "String"}}])
        self.assertEqual(doc["tilestats"]["layers"][0]["attributes"], [{"attribute": "name", "count": 1}])

    def test_build_scripts_do_not_read_host_or_home(self):
        for name in ("build_tiles_v2.py", "build_places_v2.py", "build_tiles_grid.py"):
            text = (REPO / "tools/tiles-r2" / name).read_text(encoding="utf-8")
            for needle in ("gethostname", "getpass", "Path.home", "platform.node", ".resolve()}"):
                self.assertNotIn(needle, text, f"{name} uses {needle}")


if __name__ == "__main__":
    unittest.main()
