"""Tests for the per-occupancy dated-places builder (python3 -m unittest scripts/test_build_occupancy_dated_places.py)."""

from __future__ import annotations

import json
import copy
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_occupancy_dated_places as builder  # noqa: E402


def write_jsonl(path: Path, rows: list[dict]) -> None:
    path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")


BASE_ROW = {
    "task_id": "nz-t1",
    "parent_evidence_draft_id": "ed1",
    "claim_status": "submitted",
    "contract_version": "occupancy_v1",
    "location_mode": "building_identified",
    "location_basis": "map_placement",
    "location_confidence": "high",
    "confidence": "moderate",
    "confidence_basis": "b",
    "source_basis": "named_public_source",
    "source_title": "t",
    "source_account": "a",
    "privacy_flag": "clear",
    "created_by": "u1",
    "created_at": 1,
    "updated_at": 1,
}


# place_year_states rows for one place, one per target year, with the given statuses
def grid_rows(site_id: str, task_id: str, statuses: dict[int, str], country: str = "NZ") -> list[dict]:
    return [
        {"site_id": site_id, "map_ref": site_id, "task_id": task_id, "country_code": country, "target_year": year, "status": status}
        for year, status in sorted(statuses.items())
    ]


# the base export's nz place counted in the years its two accepted periods cover
NZ_GRID = grid_rows("site-nz-1", "nz-t1", {1950: "present", 2013: "present"})


class BoundsTests(unittest.TestCase):
    def test_known_dates_pin_both_bounds(self):
        bounds = builder.occupancy_bounds({**BASE_ROW, "start_mode": "known", "start_date": "1899-05", "end_mode": "known", "end_date": "1960"})
        self.assertEqual((bounds["start_lower"], bounds["start_upper"]), (1899, 1899))
        self.assertEqual((bounds["end_lower"], bounds["end_upper"]), (1960, 1960))
        self.assertEqual(builder.predicate_years(bounds), (1899, 1960))

    def test_between_and_after_leave_the_right_bound_open(self):
        bounds = builder.occupancy_bounds({**BASE_ROW, "start_mode": "between", "start_not_earlier_than": "1899", "start_not_later_than": "1901", "end_mode": "after", "end_not_earlier_than": "1955"})
        self.assertEqual((bounds["start_lower"], bounds["start_upper"]), (1899, 1901))
        self.assertEqual((bounds["end_lower"], bounds["end_upper"]), (1955, None))
        # start_year is the earliest possible start; an open end renders as still standing
        self.assertEqual(builder.predicate_years(bounds), (1899, None))

    def test_by_start_uses_the_upper_bound_for_start_year(self):
        bounds = builder.occupancy_bounds({**BASE_ROW, "start_mode": "by", "start_not_later_than": "1920", "end_mode": "still_active", "still_active_asof": "2010-06-01"})
        self.assertEqual((bounds["start_lower"], bounds["start_upper"]), (None, 1920))
        self.assertEqual(builder.predicate_years(bounds), (1920, None))

    def test_unknown_start_never_renders_and_unknown_end_is_flagged(self):
        bounds = builder.occupancy_bounds({**BASE_ROW, "start_mode": "unknown", "end_mode": "unknown"})
        self.assertEqual(builder.predicate_years(bounds), (None, None))
        self.assertTrue(bounds["end_unknown"])


class BuildTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.regions = root / "regions"
        (self.regions / "nz" / "data").mkdir(parents=True)
        (self.regions / "vu" / "data").mkdir(parents=True)
        # nz already carries an osm feature and a stale reviewed feature to be replaced
        (self.regions / "nz" / "data" / "dated_places.geojson").write_text(json.dumps({
            "type": "FeatureCollection",
            "attribution": "osm",
            "features": [
                {"type": "Feature", "geometry": {"type": "Point", "coordinates": [174.1, -35.2]},
                 "properties": {"osm_type": "way", "osm_id": 156937962, "name": "Christ Church", "religion": "christian", "denomination": "anglican", "start_year": 1835, "end_year": None}},
                {"type": "Feature", "geometry": {"type": "Point", "coordinates": [0, 0]},
                 "properties": {"source": "reviewed_occupancy", "kind": "occupancy", "name": "stale", "start_year": 1, "end_year": 2}},
            ],
        }), encoding="utf-8")
        (self.regions / "vu" / "data" / "dated_places.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": []}), encoding="utf-8")
        self.export = root / "export-1"
        self.export.mkdir()
        (self.export / "export_manifest.json").write_text(json.dumps({"export_batch_id": "batch-7"}), encoding="utf-8")
        write_jsonl(self.export / "tasks.jsonl", [
            {"task_id": "nz-t1", "country_code": "NZ", "name": "St Test", "candidate_site_id": "site-nz-1", "matched_osm_id": "156937962", "osm_object_type": "way"},
            {"task_id": "vu-t1", "country_code": "VU", "name": "Port Vila Chapel"},
        ])
        write_jsonl(self.export / "site_occupancies.jsonl", [
            {**BASE_ROW, "occupancy_id": "o1", "segment_index": 0, "start_mode": "between", "start_not_earlier_than": "1899", "start_not_later_than": "1901", "start_basis": "founding_stated", "end_mode": "known", "end_date": "1960", "end_basis": "closure_stated", "end_reason": "relocated", "location_relation": "distinct", "latitude": -41.30, "longitude": 174.79, "location_mode": "approximate_area", "location_basis": "address_or_locality", "uncertainty_radius_m": 300},
            {**BASE_ROW, "occupancy_id": "o2", "segment_index": 1, "start_mode": "known", "start_date": "1961", "start_basis": "building_dedication", "end_mode": "still_active", "end_basis": "unknown", "still_active_asof": "2026-08-15", "location_relation": "same_as_task_point", "latitude": -41.29, "longitude": 174.78},
            {**BASE_ROW, "occupancy_id": "o3", "segment_index": 2, "start_mode": "known", "start_date": "1970", "start_basis": "founding_stated", "end_mode": "unknown", "end_basis": "unknown", "location_relation": "same_as_task_point", "latitude": -41.29, "longitude": 174.78},
            {**BASE_ROW, "occupancy_id": "old", "segment_index": 0, "claim_status": "superseded", "start_mode": "known", "start_date": "1900", "start_basis": "founding_stated", "end_mode": "unknown", "end_basis": "unknown", "location_relation": "same_as_task_point", "latitude": -41.29, "longitude": 174.78},
            {**BASE_ROW, "task_id": "vu-t1", "parent_evidence_draft_id": "ed9", "occupancy_id": "v1", "segment_index": 0, "start_mode": "known", "start_date": "1950", "start_basis": "founding_stated", "end_mode": "still_active", "end_basis": "unknown", "still_active_asof": "2020-01-01", "location_relation": "same_as_task_point", "latitude": -17.74, "longitude": 168.32},
        ])
        write_jsonl(self.export / "derived_year_locations.jsonl", [
            {"occupancy_id": "o1", "review_state": "reviewer_confirmed", "target_year": 1950},
            {"occupancy_id": "o2", "review_state": "reviewer_confirmed", "target_year": 2013},
            {"occupancy_id": "o3", "review_state": "derived_unconfirmed", "target_year": 2018},
            {"occupancy_id": "old", "review_state": "reviewer_confirmed", "target_year": 2013},
            {"occupancy_id": "v1", "review_state": "reviewer_overridden", "target_year": 1989},
        ])

    def tearDown(self):
        self.tmp.cleanup()

    def test_build_writes_accepted_occupancies_and_keeps_osm(self):
        summary = builder.build_products([self.export], self.regions)
        nz = json.loads((self.regions / "nz" / "data" / "dated_places.geojson").read_text(encoding="utf-8"))
        props = [f["properties"] for f in nz["features"]]
        # osm feature kept, stale reviewed feature gone, unconfirmed and superseded rows excluded
        self.assertEqual(props[0]["osm_id"], 156937962)
        self.assertNotIn("stale", [p.get("name") for p in props])
        kinds = [(p.get("kind"), p.get("occupancy_id")) for p in props[1:]]
        self.assertEqual(kinds, [("occupancy", "o1"), ("occupancy", "o2"), ("transition", None)])
        self.assertEqual(nz["attribution"], "osm")
        self.assertEqual(summary["countries"]["NZ"]["occupancy_features"], 2)
        self.assertEqual(summary["countries"]["NZ"]["transition_features"], 1)
        self.assertTrue(summary["countries"]["NZ"]["written"])

    def test_v2_cards_that_record_no_worship_are_not_drawn_or_counted(self):
        # definition 0.1.7: did_not_take_place (other purposes only) and not_stated (unknown)
        # are not periods of worship; a took_place card and a v1 card are
        rows = [json.loads(line) for line in (self.export / "site_occupancies.jsonl").read_text(encoding="utf-8").splitlines()]
        v2 = {**BASE_ROW, "contract_version": "occupancy_v2", "start_mode": "known", "start_basis": "founding_stated", "end_mode": "known", "end_basis": "closure_stated", "location_relation": "same_as_task_point", "latitude": -41.29, "longitude": 174.78}
        rows += [
            {**v2, "occupancy_id": "w1", "segment_index": 3, "start_date": "1980", "end_date": "1985", "occurrence": "took_place"},
            {**v2, "occupancy_id": "w2", "segment_index": 4, "start_date": "1986", "end_date": "1990", "occurrence": "did_not_take_place"},
            {**v2, "occupancy_id": "w3", "segment_index": 5, "start_date": "1991", "end_date": "1995", "occurrence": "not_stated"},
        ]
        write_jsonl(self.export / "site_occupancies.jsonl", rows)
        locations = [json.loads(line) for line in (self.export / "derived_year_locations.jsonl").read_text(encoding="utf-8").splitlines()]
        locations += [{"occupancy_id": oid, "review_state": "reviewer_confirmed", "target_year": 2013} for oid in ("w1", "w2", "w3")]
        write_jsonl(self.export / "derived_year_locations.jsonl", locations)
        summary = builder.build_products([self.export], self.regions)
        nz = json.loads((self.regions / "nz" / "data" / "dated_places.geojson").read_text(encoding="utf-8"))
        drawn = {f["properties"].get("occupancy_id") for f in nz["features"] if f["properties"].get("kind") == "occupancy"}
        self.assertEqual(drawn, {"o1", "o2", "w1"})
        self.assertEqual(summary["countries"]["NZ"]["not_worship_dropped"], 2)
        self.assertTrue(builder.records_worship({"contract_version": "occupancy_v1"}))
        self.assertFalse(builder.records_worship({"occurrence": "not_stated"}))

    def test_rows_not_cleared_for_publication_are_not_drawn(self):
        # a restricted period, a restricted draft, and a restricted claim each keep their draft's
        # periods off the public map
        rows = [json.loads(line) for line in (self.export / "site_occupancies.jsonl").read_text(encoding="utf-8").splitlines()]
        rows = [{**row, "privacy_flag": "restricted"} if row["occupancy_id"] == "o2" else row for row in rows]
        write_jsonl(self.export / "site_occupancies.jsonl", rows)
        summary = builder.build_products([self.export], self.regions, dry_run=True)
        self.assertEqual(summary["countries"]["NZ"]["occupancy_features"], 0)
        self.assertEqual(summary["countries"]["NZ"]["transition_features"], 0)
        # the draft's two accepted periods (o3 is unconfirmed and never drawn)
        self.assertEqual(summary["countries"]["NZ"]["not_cleared_dropped"], 2)
        # vu: its one period is confirmed and drawn while its evidence is clear
        locations = [json.loads(line) for line in (self.export / "derived_year_locations.jsonl").read_text(encoding="utf-8").splitlines()]
        write_jsonl(self.export / "derived_year_locations.jsonl", [{**row, "review_state": "reviewer_confirmed"} if row["occupancy_id"] == "v1" else row for row in locations])
        summary = builder.build_products([self.export], self.regions, dry_run=True)
        self.assertEqual(summary["countries"]["VU"]["occupancy_features"], 1)
        # its draft restricted
        write_jsonl(self.export / "evidence_drafts.jsonl", [{"evidence_draft_id": "ed9", "privacy_flag": "restricted"}])
        summary = builder.build_products([self.export], self.regions, dry_run=True)
        self.assertEqual(summary["countries"]["VU"]["occupancy_features"], 0)
        # a claim on the vu draft alone
        write_jsonl(self.export / "evidence_drafts.jsonl", [{"evidence_draft_id": "ed9", "privacy_flag": "clear"}])
        write_jsonl(self.export / "historical_claims.jsonl", [{"parent_evidence_draft_id": "ed9", "claim_status": "submitted", "privacy_flag": "restricted"}])
        summary = builder.build_products([self.export], self.regions, dry_run=True)
        self.assertEqual(summary["countries"]["VU"]["occupancy_features"], 0)
        self.assertEqual(summary["countries"]["VU"]["not_cleared_dropped"], 1)

    def test_v2_features_carry_the_registry_site_id_so_places_at_one_point_stay_apart(self):
        write_jsonl(self.export / "tasks.jsonl", [
            {"task_id": "nz-t1", "country_code": "NZ", "name": "Chapel A", "matched_current_site_id": "n1"},
            {"task_id": "nz-t2", "country_code": "NZ", "name": "Chapel B", "matched_current_site_id": "n1"},
        ])
        period = {**BASE_ROW, "segment_index": 0, "start_mode": "known", "start_date": "1950", "start_basis": "founding_stated", "end_mode": "still_active", "end_basis": "unknown", "still_active_asof": "2020-01-01", "location_relation": "same_as_task_point", "latitude": -41.29, "longitude": 174.78}
        write_jsonl(self.export / "site_occupancies.jsonl", [
            {**period, "occupancy_id": "a1"},
            {**period, "task_id": "nz-t2", "parent_evidence_draft_id": "ed2", "occupancy_id": "b1"},
        ])
        write_jsonl(self.export / "derived_year_locations.jsonl", [{"occupancy_id": oid, "review_state": "reviewer_confirmed", "target_year": 2013} for oid in ("a1", "b1")])
        write_jsonl(self.export / "place_registry.jsonl", [
            {"site_id": "osm:node/1", "status": "active", "replaced_by": [], "refs": [{"ref": "nz-t1", "ref_kind": "task"}]},
            {"site_id": "pow:aaaaaaaaaaaaaaaaaaaaaaaaaa", "status": "active", "replaced_by": [], "refs": [{"ref": "nz-t2", "ref_kind": "task"}]},
        ])
        write_jsonl(self.export / "place_year_states.jsonl", grid_rows("osm:node/1", "nz-t1", {2013: "present"}) + grid_rows("pow:aaaaaaaaaaaaaaaaaaaaaaaaaa", "nz-t2", {2013: "present"}))
        builder.build_products([self.export], self.regions)
        nz = json.loads((self.regions / "nz" / "data" / "dated_places.geojson").read_text(encoding="utf-8"))
        ids = sorted(f["properties"]["pow_site_id"] for f in nz["features"] if f["properties"].get("kind") == "occupancy")
        self.assertEqual(ids, ["osm:node/1", "pow:aaaaaaaaaaaaaaaaaaaaaaaaaa"])

    # the authority decision of the nz task and the settled locations of its two counted years,
    # in the shape a frozen v2 bundle carries them
    def settle_nz_years(self) -> None:
        write_jsonl(self.export / "review_decisions.jsonl", [{"review_decision_id": "rd1", "task_id": "nz-t1", "evidence_draft_id": "ed1", "decision_status": "accepted_for_export", "created_at": 1}])
        write_jsonl(self.export / "derived_year_locations.jsonl", [
            {"task_id": "nz-t1", "parent_evidence_draft_id": "ed1", "occupancy_id": "o1", "review_state": "reviewer_confirmed", "target_year": 1950, "longitude": 174.79, "latitude": -41.30},
            {"task_id": "nz-t1", "parent_evidence_draft_id": "ed1", "occupancy_id": "o2", "review_state": "reviewer_confirmed", "target_year": 2013, "longitude": 174.78, "latitude": -41.29},
        ])

    def write_v2(self, export: Path, batch: str, frozen_at: int, registry: list[dict], grid: list[dict] | None = None) -> None:
        (export / "export_manifest.json").write_text(json.dumps({"export_batch_id": batch, "bundle_contract": "pow-export-bundle.v2", "frozen_at": frozen_at}), encoding="utf-8")
        write_jsonl(export / "place_registry.jsonl", registry)
        write_jsonl(export / "place_year_states.jsonl", grid or [])

    def test_a_v2_place_the_registry_does_not_list_as_active_is_not_drawn(self):
        place = {"site_id": "site-nz-1", "replaced_by": [], "refs": [{"ref": "nz-t1", "ref_kind": "task"}]}
        self.write_v2(self.export, "batch-7", 100, [{**place, "status": "active"}], NZ_GRID)
        self.settle_nz_years()
        summary = builder.build_products([self.export], self.regions, dry_run=True)
        self.assertEqual(summary["countries"]["NZ"]["occupancy_features"], 2)
        # the registry lists the place as retired: its periods are not drawn
        self.write_v2(self.export, "batch-7", 100, [{**place, "status": "retired", "replaced_by": ["site-nz-2"]}])
        summary = builder.build_products([self.export], self.regions, dry_run=True)
        self.assertEqual(summary["countries"]["NZ"]["occupancy_features"], 0)
        self.assertEqual(summary["countries"]["NZ"]["transition_features"], 0)
        self.assertEqual(summary["countries"]["NZ"]["not_registered_dropped"], 2)
        # a v2 bundle whose registry omits the task altogether (a private place) draws nothing for it
        self.write_v2(self.export, "batch-7", 100, [])
        summary = builder.build_products([self.export], self.regions, dry_run=True)
        self.assertEqual(summary["countries"]["NZ"]["occupancy_features"], 0)

    def test_pooled_v2_exports_drop_a_place_a_later_bundle_retires(self):
        place = {"site_id": "site-nz-1", "replaced_by": [], "refs": [{"ref": "nz-t1", "ref_kind": "task"}]}
        self.write_v2(self.export, "batch-7", 100, [{**place, "status": "active"}], NZ_GRID)
        later = self.export.parent / "export-2"
        later.mkdir()
        write_jsonl(later / "tasks.jsonl", [])
        write_jsonl(later / "site_occupancies.jsonl", [])
        write_jsonl(later / "derived_year_locations.jsonl", [])
        self.write_v2(later, "batch-8", 200, [{**place, "status": "retired", "replaced_by": ["pow:bbbbbbbbbbbbbbbbbbbbbbbbbb"], "refs": []}])
        summary = builder.build_products([self.export, later], self.regions, dry_run=True)
        self.assertEqual(summary["countries"]["NZ"]["occupancy_features"], 0)
        self.assertEqual(summary["countries"]["NZ"]["not_registered_dropped"], 2)
        # in either order
        summary = builder.build_products([later, self.export], self.regions, dry_run=True)
        self.assertEqual(summary["countries"]["NZ"]["occupancy_features"], 0)

    def later_export(self, name: str, batch: str, frozen_at: int, registry: list[dict], grid: list[dict] | None = None) -> Path:
        later = self.export.parent / name
        later.mkdir()
        write_jsonl(later / "tasks.jsonl", [])
        write_jsonl(later / "site_occupancies.jsonl", [])
        write_jsonl(later / "derived_year_locations.jsonl", [])
        self.write_v2(later, batch, frozen_at, registry, grid)
        return later

    def test_a_later_bundle_that_lists_a_place_stands_for_it_on_the_map(self):
        place = {"site_id": "site-nz-1", "replaced_by": [], "status": "active"}
        self.write_v2(self.export, "batch-7", 100, [{**place, "refs": [{"ref": "nz-t1", "ref_kind": "task"}]}], NZ_GRID)
        # a later bundle lists the place, active, through another task with no confirmed geometry
        later = self.later_export("export-3", "batch-9", 300, [{**place, "refs": [{"ref": "nz-t9", "ref_kind": "task"}]}], grid_rows("site-nz-1", "nz-t9", {1950: "present", 2013: "present"}))
        self.settle_nz_years()
        for order in ([self.export, later], [later, self.export]):
            summary = builder.build_products(order, self.regions)
            self.assertEqual(summary["countries"]["NZ"]["occupancy_features"], 0)
            self.assertEqual(summary["countries"]["NZ"]["not_registered_dropped"], 2)
            # the later grid counts the place in two years, with no reviewed location to draw it at
            self.assertEqual(summary["countries"]["NZ"]["counted_place_years"], 2)
            self.assertEqual(summary["countries"]["NZ"]["counted_place_years_without_point"], 2)
            # the output still holds one record per counted place-year, with no geometry, so
            # counting distinct site_id values in it reproduces the grid
            nz = json.loads((self.regions / "nz" / "data" / "dated_places.geojson").read_text(encoding="utf-8"))
            records = [f for f in nz["features"] if f["properties"].get("kind") == "occupancy"]
            self.assertEqual([(f["properties"]["pow_site_id"], f["properties"]["target_year"], f["geometry"]) for f in records], [("site-nz-1", 1950, None), ("site-nz-1", 2013, None)])
            for year in (1950, 2013):
                self.assertEqual(counted_sites(records, year), ["site-nz-1"])

    def test_two_bundles_frozen_at_one_moment_that_list_one_place_are_refused_in_any_order(self):
        place = {"site_id": "site-nz-1", "replaced_by": [], "status": "active", "refs": [{"ref": "nz-t1", "ref_kind": "task"}]}
        self.write_v2(self.export, "batch-7", 100, [place])
        twin = self.later_export("export-4", "batch-10", 100, [place])
        latest = self.later_export("export-5", "batch-11", 200, [place])
        for order in ([self.export, twin, latest], [latest, self.export, twin], [twin, latest, self.export]):
            with self.assertRaisesRegex(ValueError, "both list site-nz-1"):
                builder.build_products(order, self.regions, dry_run=True)

    def test_a_v2_task_its_registry_does_not_list_rules_no_place(self):
        tasks = {
            "t1": {"task_id": "t1", "matched_current_site_id": "n1", "geometry": {"type": "Point", "coordinates": MOVED}, "source_context": {"issue_report": {"original_point": ORIGINAL}}},
            "t2": {"task_id": "t2", "matched_current_site_id": "n1", "geometry": {"type": "Point", "coordinates": MOVED}, "source_context": {"issue_report": {"original_point": ORIGINAL}}},
        }
        decisions = [
            {"task_id": "t1", "decision_status": "accepted_for_export", "location_outcome": "accept_moved_point", "created_at": 1},
            {"task_id": "t2", "decision_status": "accepted_for_export", "location_outcome": "keep_original_point", "created_at": 2},
        ]
        # t1's place keeps its map ref as its site_id; t2 is a v2 task the registry does not list
        ruled = builder.location_rulings(tasks, decisions, {"t1": "n1"}, {"t1", "t2"})
        self.assertEqual(sorted(ruled), ["n1"])
        self.assertEqual(ruled["n1"]["outcome"], "accept_moved_point")

    def test_location_rulings_of_two_places_at_one_point_are_kept_apart_by_registry_site_id(self):
        tasks = {
            "t1": {"task_id": "t1", "matched_current_site_id": "n1", "geometry": {"type": "Point", "coordinates": MOVED}, "source_context": {"issue_report": {"original_point": ORIGINAL}}},
            "t2": {"task_id": "t2", "matched_current_site_id": "n1", "geometry": {"type": "Point", "coordinates": MOVED}, "source_context": {"issue_report": {"original_point": ORIGINAL}}},
        }
        decisions = [
            {"task_id": "t1", "decision_status": "accepted_for_export", "location_outcome": "accept_moved_point", "created_at": 1},
            {"task_id": "t2", "decision_status": "accepted_for_export", "location_outcome": "keep_original_point", "created_at": 2},
        ]
        # by map ref, the later ruling governs both places
        self.assertEqual(sorted(builder.location_rulings(tasks, decisions)), ["n1"])
        ruled = builder.location_rulings(tasks, decisions, {"t1": "osm:node/1", "t2": "pow:cccccccccccccccccccccccccc"})
        self.assertEqual(ruled["osm:node/1"]["outcome"], "accept_moved_point")
        self.assertEqual(ruled["pow:cccccccccccccccccccccccccc"]["outcome"], "keep_original_point")

    def test_a_move_is_drawn_within_one_community_never_across_two(self):
        v2 = {**BASE_ROW, "contract_version": "occupancy_v2", "occurrence": "took_place", "start_mode": "known", "start_basis": "founding_stated", "end_mode": "known", "end_basis": "closure_stated"}
        here = {"location_relation": "same_as_task_point", "latitude": -41.29, "longitude": 174.78}
        there = {"location_relation": "distinct", "latitude": -41.20, "longitude": 174.70, "location_mode": "building_identified", "location_basis": "map_placement"}
        # community a moves within its site; community b's period sits between a's two
        write_jsonl(self.export / "site_occupancies.jsonl", [
            {**v2, **here, "occupancy_id": "a1", "link_id": "link:aaaaaaaaaaaaaaaa", "segment_index": 0, "start_date": "1900", "end_date": "1950", "end_reason": "moved_within_site"},
            {**v2, **there, "occupancy_id": "b1", "link_id": "link:bbbbbbbbbbbbbbbb", "segment_index": 1, "start_date": "1951", "end_date": "1960"},
            {**v2, **here, "occupancy_id": "a2", "link_id": "link:aaaaaaaaaaaaaaaa", "segment_index": 2, "start_date": "1951", "end_date": "1990", "latitude": -41.291},
        ])
        write_jsonl(self.export / "derived_year_locations.jsonl", [{"occupancy_id": oid, "review_state": "reviewer_confirmed", "target_year": 1950} for oid in ("a1", "b1", "a2")])
        builder.build_products([self.export], self.regions)
        nz = json.loads((self.regions / "nz" / "data" / "dated_places.geojson").read_text(encoding="utf-8"))
        lines = [f["properties"] for f in nz["features"] if f["properties"].get("kind") == "transition"]
        self.assertEqual([(p["from_occupancy_id"], p["to_occupancy_id"]) for p in lines], [("a1", "a2")])

    def test_occupancy_feature_properties(self):
        builder.build_products([self.export], self.regions)
        nz = json.loads((self.regions / "nz" / "data" / "dated_places.geojson").read_text(encoding="utf-8"))
        first = next(f for f in nz["features"] if f["properties"].get("occupancy_id") == "o1")
        p = first["properties"]
        self.assertEqual(first["geometry"]["coordinates"], [174.79, -41.3])
        self.assertEqual((p["start_year"], p["end_year"]), (1899, 1960))
        self.assertEqual((p["start_lower"], p["start_upper"], p["end_lower"], p["end_upper"]), (1899, 1901, 1960, 1960))
        self.assertEqual(p["radius_m"], 300)
        self.assertEqual(p["pow_site_id"], "site-nz-1")
        self.assertEqual(p["end_reason"], "relocated")
        self.assertEqual(p["source"], "reviewed_occupancy")
        self.assertEqual(p["export_batch_id"], "batch-7")
        self.assertEqual((p["religion"], p["denomination"]), ("christian", "anglican"))
        self.assertAlmostEqual(p["cos_lat"], 0.751264, places=5)
        second = next(f for f in nz["features"] if f["properties"].get("occupancy_id") == "o2")
        self.assertEqual((second["properties"]["start_year"], second["properties"]["end_year"]), (1961, None))
        self.assertEqual(second["properties"]["still_active_asof"], "2026-08-15")
        self.assertNotIn("radius_m", second["properties"])
        self.assertNotIn("end_lower", second["properties"])

    def test_transition_line_spans_both_windows(self):
        builder.build_products([self.export], self.regions)
        nz = json.loads((self.regions / "nz" / "data" / "dated_places.geojson").read_text(encoding="utf-8"))
        line = next(f for f in nz["features"] if f["properties"].get("kind") == "transition")
        self.assertEqual(line["geometry"]["type"], "LineString")
        self.assertEqual(line["geometry"]["coordinates"], [[174.79, -41.3], [174.78, -41.29]])
        self.assertEqual((line["properties"]["year_lower"], line["properties"]["year_upper"]), (1960, 1961))
        self.assertEqual((line["properties"]["from_occupancy_id"], line["properties"]["to_occupancy_id"]), ("o1", "o2"))

    def test_move_within_site_draws_a_line_and_a_move_off_site_does_not(self):
        # definition 0.1.6: a building moved within its site continues at the next period's
        # position; a relocation to a distinct property ends the place here, so a later period
        # in the same record is renewed worship at this site and no line joins them
        task = {"task_id": "nz-t1", "name": "St Test"}
        here = {**BASE_ROW, "occupancy_id": "a", "end_mode": "known", "end_date": "1960", "end_basis": "closure_stated", "latitude": -41.29, "longitude": 174.78}
        nearby = {**BASE_ROW, "occupancy_id": "b", "start_mode": "known", "start_date": "1961", "start_basis": "building_dedication", "latitude": -41.2901, "longitude": 174.7801}
        same = {**nearby, "occupancy_id": "c", "latitude": -41.29, "longitude": 174.78}
        line = builder.transition_feature({**here, "end_reason": "moved_within_site"}, nearby, task, "batch-7")
        assert line is not None
        self.assertEqual(line["geometry"]["coordinates"], [[174.78, -41.29], [174.7801, -41.2901]])
        self.assertIsNone(builder.transition_feature({**here, "end_reason": "relocated"}, same, task, "batch-7"))

    def test_overridden_rows_do_not_reach_the_map_and_empty_products_stay_unwired(self):
        summary = builder.build_products([self.export], self.regions)
        vu = json.loads((self.regions / "vu" / "data" / "dated_places.geojson").read_text(encoding="utf-8"))
        self.assertEqual(vu["features"], [])
        self.assertNotIn("wiring_needed", summary["countries"]["VU"])

    def test_first_feature_flags_the_wiring_rule(self):
        write_jsonl(self.export / "derived_year_locations.jsonl", [
            {"occupancy_id": "v1", "review_state": "reviewer_confirmed", "target_year": 1989},
        ])
        summary = builder.build_products([self.export], self.regions)
        self.assertTrue(summary["countries"]["VU"]["wiring_needed"])
        self.assertEqual(summary["countries"]["VU"]["occupancy_features"], 1)

    def test_dry_run_writes_nothing(self):
        before = (self.regions / "nz" / "data" / "dated_places.geojson").read_text(encoding="utf-8")
        summary = builder.build_products([self.export], self.regions, dry_run=True)
        self.assertEqual(before, (self.regions / "nz" / "data" / "dated_places.geojson").read_text(encoding="utf-8"))
        self.assertTrue(summary["dry_run"])
        self.assertNotIn("written", summary["countries"]["NZ"])

    def test_rerun_is_idempotent(self):
        builder.build_products([self.export], self.regions)
        once = (self.regions / "nz" / "data" / "dated_places.geojson").read_text(encoding="utf-8")
        builder.build_products([self.export], self.regions)
        self.assertEqual(once, (self.regions / "nz" / "data" / "dated_places.geojson").read_text(encoding="utf-8"))


ORIGINAL = [174.7800, -41.2900]  # the record's point, where the source task's pin sits
MOVED = [174.7900, -41.2800]     # the contributor's moved pin on the revision task
DISTINCT = [174.6000, -41.4000]  # a period with its own asserted location, not on any pin


class LocationRulingTests(unittest.TestCase):
    """A reviewer's location ruling decides where a revised record's pin stands on the public map."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.regions = root / "regions"
        (self.regions / "nz" / "data").mkdir(parents=True)
        self.export = root / "export-2"
        self.export.mkdir()
        write_jsonl(self.export / "tasks.jsonl", [
            {"task_id": "nz-src", "country_code": "NZ", "name": "St Ruled", "candidate_site_id": "site-nz-9",
             "geometry": {"type": "Point", "coordinates": ORIGINAL}},
            {"task_id": "nz-rev", "country_code": "NZ", "name": "St Ruled", "matched_current_site_id": "site-nz-9",
             "geometry": {"type": "Point", "coordinates": MOVED},
             "source_context": {"issue_report": {"issue_type": "geometry_check", "original_point": ORIGINAL, "source_task_id": "nz-src"}}},
        ])
        write_jsonl(self.export / "site_occupancies.jsonl", [
            # the source task: one period on its pin, then a relocation to a period with its own point
            {**BASE_ROW, "task_id": "nz-src", "parent_evidence_draft_id": "ed-src", "occupancy_id": "s1", "segment_index": 0,
             "start_mode": "known", "start_date": "1900", "start_basis": "founding_stated", "end_mode": "known", "end_date": "1950",
             "end_basis": "closure_stated", "end_reason": "relocated", "location_relation": "same_as_task_point",
             "longitude": ORIGINAL[0], "latitude": ORIGINAL[1]},
            {**BASE_ROW, "task_id": "nz-src", "parent_evidence_draft_id": "ed-src", "occupancy_id": "s2", "segment_index": 1,
             "start_mode": "known", "start_date": "1951", "start_basis": "building_dedication", "end_mode": "still_active",
             "end_basis": "unknown", "still_active_asof": "2026-01-01", "location_relation": "distinct",
             "location_mode": "approximate_area", "location_basis": "address_or_locality",
             "longitude": DISTINCT[0], "latitude": DISTINCT[1]},
            # the revision task re-records both periods, the first on the moved pin
            {**BASE_ROW, "task_id": "nz-rev", "parent_evidence_draft_id": "ed-rev", "occupancy_id": "r1", "segment_index": 0,
             "start_mode": "known", "start_date": "1900", "start_basis": "founding_stated", "end_mode": "known", "end_date": "1950",
             "end_basis": "closure_stated", "end_reason": "relocated", "location_relation": "same_as_task_point",
             "longitude": MOVED[0], "latitude": MOVED[1]},
            {**BASE_ROW, "task_id": "nz-rev", "parent_evidence_draft_id": "ed-rev", "occupancy_id": "r2", "segment_index": 1,
             "start_mode": "known", "start_date": "1951", "start_basis": "building_dedication", "end_mode": "still_active",
             "end_basis": "unknown", "still_active_asof": "2026-01-01", "location_relation": "distinct",
             "location_mode": "approximate_area", "location_basis": "address_or_locality",
             "longitude": DISTINCT[0], "latitude": DISTINCT[1]},
        ])
        self.derived([
            {"occupancy_id": "s1", "review_state": "reviewer_confirmed", "target_year": 1936},
            {"occupancy_id": "s2", "review_state": "reviewer_confirmed", "target_year": 2013},
            {"occupancy_id": "r1", "review_state": "reviewer_confirmed", "target_year": 1936},
            {"occupancy_id": "r2", "review_state": "reviewer_confirmed", "target_year": 2013},
        ])

    def tearDown(self):
        self.tmp.cleanup()

    def derived(self, rows: list[dict]) -> None:
        write_jsonl(self.export / "derived_year_locations.jsonl", rows)

    def decide(self, *decisions: dict) -> None:
        base = {"task_id": "nz-rev", "evidence_draft_id": "ed-rev", "decision_status": "accepted_for_export", "created_at": 100}
        write_jsonl(self.export / "review_decisions.jsonl", [{**base, **d} for d in decisions])

    def features(self) -> dict[str, dict]:
        summary = builder.build_products([self.export], self.regions)
        nz = json.loads((self.regions / "nz" / "data" / "dated_places.geojson").read_text(encoding="utf-8"))
        by_id = {f["properties"].get("occupancy_id") or f["properties"].get("kind"): f for f in nz["features"]}
        by_id["_summary"] = summary["countries"]["NZ"]
        return by_id

    def test_no_decisions_file_leaves_every_row_on_its_own_point(self):
        f = self.features()
        # an unreviewed revision supersedes nothing: source and revision both draw, each where placed
        self.assertEqual(f["s1"]["geometry"]["coordinates"], ORIGINAL)
        self.assertEqual(f["r1"]["geometry"]["coordinates"], MOVED)
        self.assertEqual(f["_summary"]["occupancy_features"], 4)
        self.assertNotIn("location_outcome", f["s1"]["properties"])
        self.assertNotIn("location_uncertain_dropped", f["_summary"])
        self.assertNotIn("superseded_by_revision_dropped", f["_summary"])

    def test_accept_moved_point_moves_the_whole_site_to_the_new_pin(self):
        self.decide({"location_outcome": "accept_moved_point"})
        f = self.features()
        # the accepted revision replaces the source's set; its pinned row stands at the moved point
        # and the asserted period keeps its own
        self.assertNotIn("s1", f)
        self.assertNotIn("s2", f)
        self.assertEqual(f["r1"]["geometry"]["coordinates"], MOVED)
        self.assertEqual(f["r2"]["geometry"]["coordinates"], DISTINCT)
        self.assertEqual(f["r1"]["properties"]["location_outcome"], "accept_moved_point")
        self.assertNotIn("location_ruled_by_task_id", f["r1"]["properties"])
        self.assertNotIn("location_outcome", f["r2"]["properties"])
        # the relocation line starts from the ruled point
        self.assertEqual(f["transition"]["geometry"]["coordinates"], [MOVED, DISTINCT])
        self.assertEqual(f["_summary"]["occupancy_features"], 2)
        self.assertEqual(f["_summary"]["superseded_by_revision_dropped"], 2)

    def test_keep_original_point_returns_the_revision_to_the_record(self):
        self.decide({"location_outcome": "keep_original_point"})
        f = self.features()
        self.assertEqual(f["r1"]["geometry"]["coordinates"], ORIGINAL)
        self.assertEqual(f["r1"]["properties"]["location_outcome"], "keep_original_point")
        self.assertNotIn("s1", f)
        self.assertEqual(f["transition"]["geometry"]["coordinates"], [ORIGINAL, DISTINCT])

    def test_uncertain_takes_the_pinned_rows_off_the_map(self):
        self.decide({"location_outcome": "uncertain"})
        f = self.features()
        self.assertNotIn("s1", f)
        self.assertNotIn("r1", f)
        self.assertNotIn("transition", f)
        self.assertEqual(f["r2"]["geometry"]["coordinates"], DISTINCT)
        self.assertEqual(f["_summary"]["occupancy_features"], 1)
        self.assertEqual(f["_summary"]["location_uncertain_dropped"], 1)
        self.assertEqual(f["_summary"]["superseded_by_revision_dropped"], 2)

    def test_source_ruling_moves_the_source_rows_when_the_revision_recorded_nothing(self):
        # the revision's rows were overridden, so it records nothing and supersedes nothing;
        # its accepted ruling still moves the source's pinned row
        self.derived([
            {"occupancy_id": "s1", "review_state": "reviewer_confirmed", "target_year": 1936},
            {"occupancy_id": "s2", "review_state": "reviewer_confirmed", "target_year": 2013},
            {"occupancy_id": "r1", "review_state": "reviewer_overridden", "target_year": 1936},
            {"occupancy_id": "r2", "review_state": "reviewer_overridden", "target_year": 2013},
        ])
        self.decide({"location_outcome": "accept_moved_point"})
        f = self.features()
        self.assertEqual(f["s1"]["geometry"]["coordinates"], MOVED)
        self.assertEqual(f["s1"]["properties"]["location_ruled_by_task_id"], "nz-rev")
        self.assertEqual(f["s2"]["geometry"]["coordinates"], DISTINCT)
        self.assertNotIn("r1", f)
        self.assertNotIn("superseded_by_revision_dropped", f["_summary"])

    def test_a_revision_of_a_revision_retires_every_earlier_link(self):
        tasks = builder.read_jsonl(self.export / "tasks.jsonl")
        tasks.append({"task_id": "nz-rev2", "country_code": "NZ", "name": "St Ruled", "matched_current_site_id": "site-nz-9",
                      "geometry": {"type": "Point", "coordinates": MOVED},
                      "source_context": {"issue_report": {"issue_type": "verify_existing_site", "source_task_id": "nz-rev"}}})
        write_jsonl(self.export / "tasks.jsonl", tasks)
        rows = builder.read_jsonl(self.export / "site_occupancies.jsonl")
        rows.append({**BASE_ROW, "task_id": "nz-rev2", "parent_evidence_draft_id": "ed-rev2", "occupancy_id": "q1", "segment_index": 0,
                     "start_mode": "known", "start_date": "1900", "start_basis": "founding_stated", "end_mode": "still_active",
                     "end_basis": "unknown", "still_active_asof": "2026-01-01", "location_relation": "same_as_task_point",
                     "longitude": MOVED[0], "latitude": MOVED[1]})
        write_jsonl(self.export / "site_occupancies.jsonl", rows)
        self.derived(builder.read_jsonl(self.export / "derived_year_locations.jsonl")
                     + [{"occupancy_id": "q1", "review_state": "reviewer_confirmed", "target_year": 2013}])
        self.decide({"location_outcome": "accept_moved_point"},
                    {"task_id": "nz-rev2", "evidence_draft_id": "ed-rev2", "created_at": 200})
        f = self.features()
        self.assertEqual(sorted(k for k in f if k != "_summary"), ["q1"])
        self.assertEqual(f["_summary"]["superseded_by_revision_dropped"], 4)

    def test_superseded_tasks_needs_an_accepted_recording_revision(self):
        tasks = {
            "src": {"task_id": "src"},
            "rev": {"task_id": "rev", "source_context": {"issue_report": {"source_task_id": "src"}}},
            "self": {"task_id": "self", "source_context": {"issue_report": {"source_task_id": "self"}}},
        }
        accepted = [{"task_id": "rev", "decision_status": "accepted_for_export"}]
        self.assertEqual(builder.superseded_tasks(tasks, accepted, {"rev"}), {"src": "rev"})
        self.assertEqual(builder.superseded_tasks(tasks, accepted, set()), {})
        self.assertEqual(builder.superseded_tasks(tasks, [{"task_id": "rev", "decision_status": "needs_more_evidence"}], {"rev"}), {})
        self.assertEqual(builder.superseded_tasks(tasks, accepted + [{"task_id": "self", "decision_status": "accepted_for_export"}], {"rev", "self"}), {"src": "rev"})

    # a source set, an intermediate pin-only revision, and a recording revision of that revision
    def recording_after_pin_only_revision(self, middle_accepted=True):
        tasks = builder.read_jsonl(self.export / "tasks.jsonl")
        tasks.append({"task_id": "nz-rev2", "country_code": "NZ", "name": "St Ruled",
                      "geometry": {"type": "Point", "coordinates": MOVED},
                      "source_context": {"issue_report": {"source_task_id": "nz-rev", "original_point": MOVED}}})
        write_jsonl(self.export / "tasks.jsonl", tasks)
        rows = builder.read_jsonl(self.export / "site_occupancies.jsonl")
        replacement = {**next(row for row in rows if row["occupancy_id"] == "r1"),
                       "task_id": "nz-rev2", "parent_evidence_draft_id": "ed-rev2", "occupancy_id": "q1"}
        write_jsonl(self.export / "site_occupancies.jsonl", [row for row in rows if row["task_id"] == "nz-src"] + [replacement])
        self.derived([
            {"occupancy_id": "s1", "review_state": "reviewer_confirmed"},
            {"occupancy_id": "s2", "review_state": "reviewer_confirmed"},
            {"occupancy_id": "q1", "review_state": "reviewer_confirmed"},
        ])
        decisions = [{"task_id": "nz-rev2", "evidence_draft_id": "ed-rev2", "created_at": 200}]
        if middle_accepted:
            decisions.append({"location_outcome": "accept_moved_point"})
        self.decide(*decisions)

    def test_supersession_crosses_accepted_recording_free_links_and_batches(self):
        self.recording_after_pin_only_revision()
        features = self.features()
        self.assertEqual(sorted(key for key in features if key != "_summary"), ["q1"])
        self.assertEqual(features["_summary"]["superseded_by_revision_dropped"], 2)
        expected = self.product_without_batches([self.export])
        paths = self.split_exports()
        self.assertEqual(self.product_without_batches(paths), expected)
        self.assertEqual(self.product_without_batches(list(reversed(paths))), expected)

    def test_unaccepted_intermediate_revision_does_not_retire_its_source(self):
        self.recording_after_pin_only_revision(middle_accepted=False)
        features = self.features()
        self.assertEqual(sorted(key for key in features if key != "_summary"), ["q1", "s1", "s2", "transition"])
        self.assertNotIn("superseded_by_revision_dropped", features["_summary"])

    def test_latest_accepting_decision_rules(self):
        self.decide({"location_outcome": "accept_moved_point", "created_at": 100},
                    {"location_outcome": "keep_original_point", "created_at": 200})
        f = self.features()
        self.assertEqual(f["r1"]["geometry"]["coordinates"], ORIGINAL)

    def test_decisions_without_a_ruling_or_not_accepted_are_ignored(self):
        self.decide({"decision_status": "accepted_for_export"},
                    {"location_outcome": "keep_original_point", "decision_status": "needs_more_evidence", "created_at": 300})
        f = self.features()
        self.assertEqual(f["r1"]["geometry"]["coordinates"], MOVED)
        self.assertNotIn("location_outcome", f["r1"]["properties"])

    def test_ruling_applies_only_to_rows_on_one_of_the_two_points(self):
        ruling = {"outcome": "accept_moved_point", "original": tuple(ORIGINAL), "moved": tuple(MOVED),
                  "accepted": tuple(MOVED), "task_id": "nz-rev", "created_at": 1}
        on_pin = {"location_relation": "same_as_task_point", "longitude": ORIGINAL[0], "latitude": ORIGINAL[1]}
        elsewhere = {"location_relation": "same_as_task_point", "longitude": 170.0, "latitude": -45.0}
        asserted = {"location_relation": "distinct", "longitude": ORIGINAL[0], "latitude": ORIGINAL[1]}
        self.assertTrue(builder.ruling_applies(on_pin, ruling))
        self.assertFalse(builder.ruling_applies(elsewhere, ruling))
        self.assertFalse(builder.ruling_applies(asserted, ruling))
        self.assertFalse(builder.ruling_applies(on_pin, None))
        self.assertEqual(builder.ruled_point(on_pin, ruling), tuple(MOVED))
        self.assertEqual(builder.ruled_point(elsewhere, ruling), (170.0, -45.0))

    # split the fixture by task while preserving each row's export batch
    def split_exports(self):
        data = builder.load_export(self.export)
        paths = []
        for task_id, task in data["tasks"].items():
            path = self.export.parent / task_id
            path.mkdir(exist_ok=True)
            rows = [row for row in data["occupancies"] if row["task_id"] == task_id]
            ids = {row["occupancy_id"] for row in rows}
            write_jsonl(path / "tasks.jsonl", [task])
            write_jsonl(path / "site_occupancies.jsonl", rows)
            write_jsonl(path / "derived_year_locations.jsonl", [row for row in data["derived_locations"] if row["occupancy_id"] in ids])
            write_jsonl(path / "review_decisions.jsonl", [row for row in data["review_decisions"] if row["task_id"] == task_id])
            paths.append(path)
        return paths

    # public features with only the input batch label removed for partition comparisons
    def product_without_batches(self, paths):
        summary = builder.build_products(paths, self.regions)
        product = json.loads((self.regions / "nz" / "data" / "dated_places.geojson").read_text())
        for feature in product["features"]:
            feature["properties"].pop("export_batch_id")
        summary["countries"]["NZ"].pop("wiring_needed", None)
        return product, summary["countries"]["NZ"]

    def test_location_outcomes_do_not_depend_on_export_partition_or_order(self):
        for outcome in builder.LOCATION_OUTCOMES:
            with self.subTest(outcome=outcome):
                self.decide({"location_outcome": outcome})
                expected, expected_summary = self.product_without_batches([self.export])
                paths = self.split_exports()
                for ordered in (paths, list(reversed(paths))):
                    actual, summary = self.product_without_batches(ordered)
                    self.assertEqual(actual, expected)
                    self.assertEqual(summary, expected_summary)

    def test_split_exports_retain_feature_batch_ids(self):
        self.decide({"location_outcome": "accept_moved_point"})
        builder.build_products(self.split_exports(), self.regions)
        product = json.loads((self.regions / "nz" / "data" / "dated_places.geojson").read_text())
        for feature in product["features"]:
            self.assertEqual(feature["properties"]["export_batch_id"], feature["properties"]["task_id"])

    def test_location_only_revision_resolves_a_nomination_through_its_source(self):
        tasks = builder.read_jsonl(self.export / "tasks.jsonl")
        tasks[1].pop("matched_current_site_id")
        write_jsonl(self.export / "tasks.jsonl", tasks)
        write_jsonl(self.export / "site_occupancies.jsonl", [row for row in builder.read_jsonl(self.export / "site_occupancies.jsonl") if row["task_id"] == "nz-src"])
        self.decide({"location_outcome": "accept_moved_point"})
        features = self.features()
        self.assertEqual(features["s1"]["geometry"]["coordinates"], MOVED)
        self.assertEqual(features["s1"]["properties"]["location_ruled_by_task_id"], "nz-rev")
        self.assertEqual(features["s2"]["geometry"]["coordinates"], DISTINCT)

    def test_repeated_pin_only_revisions_apply_to_the_original_occupancy(self):
        third = [174.8, -41.27]
        tasks = builder.read_jsonl(self.export / "tasks.jsonl")
        tasks.append({"task_id": "nz-rev2", "country_code": "NZ", "name": "St Ruled",
                      "geometry": {"type": "Point", "coordinates": third},
                      "source_context": {"issue_report": {"source_task_id": "nz-rev", "original_point": MOVED}}})
        write_jsonl(self.export / "tasks.jsonl", tasks)
        write_jsonl(self.export / "site_occupancies.jsonl", [row for row in builder.read_jsonl(self.export / "site_occupancies.jsonl") if row["task_id"] == "nz-src"])
        for first_outcome in builder.LOCATION_OUTCOMES:
            for outcome, expected in (("accept_moved_point", third), ("keep_original_point", MOVED), ("uncertain", None)):
                with self.subTest(first=first_outcome, last=outcome):
                    self.decide({"location_outcome": first_outcome},
                                {"task_id": "nz-rev2", "location_outcome": outcome, "created_at": 200})
                    features = self.features()
                    if expected is None:
                        self.assertNotIn("s1", features)
                        self.assertNotIn("transition", features)
                    else:
                        self.assertEqual(features["s1"]["geometry"]["coordinates"], expected)
                        self.assertEqual(features["transition"]["geometry"]["coordinates"], [expected, DISTINCT])
                        self.assertEqual(features["s1"]["properties"]["location_ruled_by_task_id"], "nz-rev2")
                    self.assertEqual(features["s2"]["geometry"]["coordinates"], DISTINCT)

    def test_overlapping_exports_use_the_latest_task_snapshot_once(self):
        self.decide({"location_outcome": "accept_moved_point"})
        old = builder.load_export(self.export)
        old.update(exported_at=100, export_batch_id="old")
        new = copy.deepcopy(old)
        new.update(exported_at=200, export_batch_id="new")
        new["review_decisions"][0]["location_outcome"] = "uncertain"
        for exports in ([old, new], [new, old], [old, new, new]):
            combined = builder.combine_exports(exports)
            self.assertEqual(len(combined["occupancies"]), len(new["occupancies"]))
            features = builder.features_from_export(combined, {})["NZ"]
            self.assertFalse(any(f["properties"].get("occupancy_id") in ("s1", "r1") for f in features))
            self.assertTrue(all(f["properties"]["export_batch_id"] == "new" for f in features))

    def test_conflicting_undated_exports_refuse_before_writing(self):
        self.decide({"location_outcome": "accept_moved_point"})
        self.features()
        product = self.regions / "nz" / "data" / "dated_places.geojson"
        before = product.read_bytes()
        paths = self.split_exports()
        write_jsonl(paths[1] / "review_decisions.jsonl", [{"task_id": "nz-rev", "decision_status": "accepted_for_export", "location_outcome": "uncertain"}])
        with self.assertRaisesRegex(ValueError, "Conflicting export snapshots"):
            builder.build_products([self.export, *paths], self.regions)
        self.assertEqual(product.read_bytes(), before)

    def test_invalid_revision_lineage_refuses_the_build(self):
        data = builder.load_export(self.export)
        data["tasks"]["nz-src"]["source_context"] = {"issue_report": {"source_task_id": "nz-rev"}}
        with self.assertRaisesRegex(ValueError, "cycle"):
            builder.combine_exports([data])
        data["tasks"]["nz-src"].pop("source_context")
        data["tasks"]["nz-src"]["country_code"] = "VU"
        with self.assertRaisesRegex(ValueError, "different countries"):
            builder.combine_exports([data])


FIXTURE = Path(__file__).resolve().parents[1] / "schemas" / "fixtures" / "pow-export-bundle.v2"
FIXTURE_SITE = "osm:node/9000000001"


def read_rows(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


# the site_ids of the points the map draws as alive in a year, by its predicate (point
# geometry, start_year present and at most the year, end_year absent, null or at least the year)
def alive_sites(features: list[dict], year: int) -> list[str]:
    out = []
    for feature in features:
        props = feature["properties"]
        start, end = props.get("start_year"), props.get("end_year")
        if not feature.get("geometry") or feature["geometry"]["type"] != "Point" or not isinstance(start, int) or start > year:
            continue
        if end is None or end >= year:
            out.append(props.get("pow_site_id"))
    return sorted(out)


# the distinct site_ids the output counts in a year: its annual records for that year, drawn or not
def counted_sites(features: list[dict], year: int) -> list[str]:
    return sorted({
        f["properties"]["pow_site_id"]
        for f in features
        if f["properties"].get("kind") == "occupancy" and f["properties"].get("target_year") == year
    })


class FrozenGridTests(unittest.TestCase):
    """The counted points of a v2 place follow the frozen place-year grid, one site_id per year."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.regions = root / "regions"
        (self.regions / "vu" / "data").mkdir(parents=True)
        self.product = self.regions / "vu" / "data" / "dated_places.geojson"
        self.product.write_text(json.dumps({"type": "FeatureCollection", "features": []}), encoding="utf-8")
        self.earlier = root / "earlier"
        self.later = root / "later"
        shutil.copytree(FIXTURE, self.earlier)
        shutil.copytree(FIXTURE, self.later)
        self.period = read_rows(FIXTURE / "site_occupancies.jsonl")[0]
        self.location = read_rows(FIXTURE / "derived_year_locations.jsonl")[1]

    def tearDown(self):
        self.tmp.cleanup()

    def reviewed(self) -> list[dict]:
        return [f for f in json.loads(self.product.read_text(encoding="utf-8"))["features"] if f["properties"].get("source") == "reviewed_occupancy"]

    def set_grid(self, export: Path, statuses: dict[int, str], basis: dict[int, str] | None = None) -> None:
        rows = read_rows(export / "place_year_states.jsonl")
        for row in rows:
            row["status"] = statuses[row["target_year"]]
            row["basis"] = (basis or {}).get(row["target_year"], "source_observation") if row["status"] != "not_assessed" else None
        write_jsonl(export / "place_year_states.jsonl", rows)

    # write a bundle's periods and the settled location of each target year: located maps a
    # year to the period whose point the reviewer confirmed for it, on the draft of that period
    def set_periods(self, export: Path, periods: list[dict], located: dict[int, str]) -> None:
        write_jsonl(export / "site_occupancies.jsonl", periods)
        by_id = {p["occupancy_id"]: p for p in periods}
        write_jsonl(export / "derived_year_locations.jsonl", [
            {**self.location, "derived_location_id": f"loc:{year}:{oid}", "task_id": by_id[oid]["task_id"], "parent_evidence_draft_id": by_id[oid]["parent_evidence_draft_id"],
             "occupancy_id": oid, "target_year": year, "longitude": by_id[oid]["longitude"], "latitude": by_id[oid]["latitude"]}
            for year, oid in sorted(located.items())
        ])

    def set_locations(self, export: Path, edit) -> None:
        rows = read_rows(export / "derived_year_locations.jsonl")
        write_jsonl(export / "derived_year_locations.jsonl", [edit(row) or row for row in rows])

    def community_period(self, occupancy_id: str, link_id: str, segment: int, start: str, end: str, **extra) -> dict:
        return {**self.period, "contract_version": "occupancy_v2", "occurrence": "took_place", "occupancy_id": occupancy_id, "link_id": link_id, "segment_index": segment, "start_date": start, "end_date": end, **extra}

    def assert_counts_follow_grid(self, features: list[dict], grid: list[dict]) -> None:
        # one site_id alive at most once in any year
        for year in range(1950, 2040):
            sites = alive_sites(features, year)
            self.assertEqual(len(sites), len(set(sites)), year)
        # in each target year, counting distinct site_id values in the output reproduces the
        # grid, and the map draws the place in no other year
        target_years = {row["target_year"] for row in grid}
        for year in sorted(target_years):
            counted = sorted({row["site_id"] for row in grid if row["target_year"] == year and row["status"] == "present"})
            self.assertEqual(counted_sites(features, year), counted, year)
        for year in range(1950, 2040):
            if year not in target_years:
                self.assertEqual(alive_sites(features, year), [], year)

    def records(self) -> list[dict]:
        return [f for f in self.reviewed() if f["properties"]["kind"] == "occupancy"]

    def test_the_frozen_fixture_draws_its_place_only_in_the_years_its_grid_counts(self):
        # the fixture's one period runs 1985-2020, and its grid counts the place in 1999 alone
        builder.build_products([self.earlier], self.regions)
        features = self.reviewed()
        self.assert_counts_follow_grid(features, read_rows(FIXTURE / "place_year_states.jsonl"))
        records = self.records()
        self.assertEqual(len(records), 1)
        point = records[0]["properties"]
        self.assertEqual(records[0]["geometry"]["coordinates"], [174.768, -41.282])
        # the record stands for its target year alone; the period's own years ride along as detail
        self.assertEqual((point["target_year"], point["start_year"], point["end_year"]), (1999, 1999, 1999))
        self.assertEqual((point["period_start_year"], point["period_end_year"]), (1985, 2020))
        self.assertEqual(alive_sites(features, 1999), [FIXTURE_SITE])
        self.assertEqual(alive_sites(features, 2000), [])
        # the founding comes from the period (1985), not from the counted year, and one record
        # of the place carries the later-foundations marker
        self.assertEqual((point["founding_year"], point["founding_record"]), (1985, True))
        self.assertNotIn("end_reason", point)
        period = next(f["properties"] for f in features if f["properties"]["kind"] == "period")
        self.assertEqual((period["period_start_year"], period["period_end_year"]), (1985, 2020))
        self.assertNotIn("start_year", period)

    def test_a_counted_year_with_no_settled_location_keeps_a_record_without_geometry(self):
        # the grid counts 1989 too, whose derived location no reviewer confirmed
        self.set_grid(self.earlier, {1989: "present", 1999: "present", 2009: "not_assessed", 2020: "not_assessed"})
        summary = builder.build_products([self.earlier], self.regions)
        features = self.reviewed()
        self.assert_counts_follow_grid(features, read_rows(self.earlier / "place_year_states.jsonl"))
        records = {f["properties"]["target_year"]: f for f in self.records()}
        self.assertEqual(sorted(records), [1989, 1999])
        self.assertIsNone(records[1989]["geometry"])
        self.assertEqual(records[1999]["geometry"]["coordinates"], [174.768, -41.282])
        # the marker sits on the first record with a point; the founding year is the place's own
        self.assertNotIn("founding_record", records[1989]["properties"])
        self.assertEqual(records[1989]["properties"]["founding_year"], 1985)
        self.assertTrue(records[1999]["properties"]["founding_record"])
        self.assertEqual(summary["countries"]["VU"]["counted_place_years"], 2)
        self.assertEqual(summary["countries"]["VU"]["counted_place_years_without_point"], 1)
        self.assertEqual(summary["countries"]["VU"]["occupancy_features"], 1)
        # a period whose evidence is not cleared leaves no point, but the counted year keeps its record
        rows = read_rows(self.earlier / "site_occupancies.jsonl")
        write_jsonl(self.earlier / "site_occupancies.jsonl", [{**row, "privacy_flag": "restricted"} for row in rows])
        builder.build_products([self.earlier], self.regions)
        self.assertEqual([(f["properties"]["target_year"], f["geometry"]) for f in self.records()], [(1989, None), (1999, None)])
        self.assert_counts_follow_grid(self.reviewed(), read_rows(self.earlier / "place_year_states.jsonl"))

    def test_a_reviewer_override_places_the_year_at_the_overridden_point(self):
        # the reviewer overrode the 1999 location, as decideDerivedYear writes it
        self.set_locations(self.earlier, lambda row: row.update(review_state="reviewer_overridden", override_longitude=174.8, override_latitude=-41.3) if row["target_year"] == 1999 else None)
        builder.build_products([self.earlier], self.regions)
        records = self.records()
        self.assertEqual([(f["properties"]["target_year"], f["geometry"]["coordinates"]) for f in records], [(1999, [174.8, -41.3])])
        self.assertTrue(records[0]["properties"]["location_overridden"])
        # confirming another year of the same period neither moves 1999 back nor adds a year
        # the grid does not count
        self.set_locations(self.earlier, lambda row: row.update(review_state="reviewer_confirmed") if row["target_year"] == 2009 else None)
        builder.build_products([self.earlier], self.regions)
        self.assertEqual([(f["properties"]["target_year"], f["geometry"]["coordinates"]) for f in self.records()], [(1999, [174.8, -41.3])])
        self.assert_counts_follow_grid(self.reviewed(), read_rows(self.earlier / "place_year_states.jsonl"))

    def test_a_year_is_located_only_from_its_own_settled_location_on_the_authority_draft(self):
        # a location confirmed for another year does not stand in for 1999 once 1999's is rejected
        self.set_locations(self.earlier, lambda row: row.update(review_state="reviewer_confirmed") if row["target_year"] == 2009 else row.update(review_state="reviewer_rejected") if row["target_year"] == 1999 else None)
        builder.build_products([self.earlier], self.regions)
        self.assertEqual([(f["properties"]["target_year"], f["geometry"]) for f in self.records()], [(1999, None)])
        # a settled 1999 location on a draft other than the authority draft is not read
        rows = read_rows(self.earlier / "derived_year_locations.jsonl")
        rows.append({**self.location, "derived_location_id": "loc:old", "parent_evidence_draft_id": "task_1:draft_old", "longitude": 170.0, "latitude": -40.0})
        write_jsonl(self.earlier / "derived_year_locations.jsonl", rows)
        builder.build_products([self.earlier], self.regions)
        self.assertEqual([(f["properties"]["target_year"], f["geometry"]) for f in self.records()], [(1999, None)])
        # the authority moves to that draft through a later accepted acceptance: its location stands
        occupancies = read_rows(self.earlier / "site_occupancies.jsonl")
        write_jsonl(self.earlier / "site_occupancies.jsonl", occupancies + [{**occupancies[0], "parent_evidence_draft_id": "task_1:draft_old"}])
        decisions = read_rows(self.earlier / "review_decisions.jsonl")
        write_jsonl(self.earlier / "review_decisions.jsonl", decisions + [{**decisions[0], "review_decision_id": "task_1:review:later", "evidence_draft_id": "task_1:draft_old", "created_at": decisions[0]["created_at"] + 10}])
        acceptances = read_rows(self.earlier / "task_acceptances.jsonl")
        write_jsonl(self.earlier / "task_acceptances.jsonl", acceptances + [{**acceptances[0], "acceptance_id": "task_1:acceptance:later", "review_decision_id": "task_1:review:later", "created_at": acceptances[0]["created_at"] + 10}])
        builder.build_products([self.earlier], self.regions)
        self.assertEqual([(f["properties"]["target_year"], f["geometry"]["coordinates"]) for f in self.records()], [(1999, [170.0, -40.0])])

    def test_pooled_bundles_draw_one_point_per_counted_year_in_either_order(self):
        # earlier bundle: two community periods at the one osm point, each 1985-2020, the place
        # counted in every target year
        self.set_periods(self.earlier, [
            self.community_period("occ-a", "link:aaaaaaaaaaaaaaaa", 0, "1985", "2020-12"),
            self.community_period("occ-b", "link:bbbbbbbbbbbbbbbb", 1, "1985", "2020-12"),
        ], {1989: "occ-a", 1999: "occ-a", 2009: "occ-b", 2020: "occ-b"})
        self.set_grid(self.earlier, {1989: "present", 1999: "present", 2009: "present", 2020: "present"})
        # later bundle: the communities' periods leave 1996-2002 uncovered and 1999 is bridged; a
        # duplicate task registered to the same place records a period at another point
        manifest = json.loads((self.later / "export_manifest.json").read_text(encoding="utf-8"))
        manifest.update({"export_batch_id": "vu-later", "frozen_at": manifest["frozen_at"] + 1000})
        (self.later / "export_manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        tasks = read_rows(self.later / "tasks.jsonl")
        tasks.append({**tasks[0], "task_id": "task_2", "name": "Duplicate record"})
        write_jsonl(self.later / "tasks.jsonl", tasks)
        registry = read_rows(self.later / "place_registry.jsonl")
        registry[0]["refs"].append({"ref": "task_2", "ref_kind": "task"})
        write_jsonl(self.later / "place_registry.jsonl", registry)
        self.set_periods(self.later, [
            self.community_period("occ-a2", "link:aaaaaaaaaaaaaaaa", 0, "1985", "1995"),
            self.community_period("occ-b2", "link:bbbbbbbbbbbbbbbb", 1, "2003", "2020-12"),
            self.community_period("occ-dup", "link:cccccccccccccccc", 0, "1950", "2020-12", task_id="task_2", parent_evidence_draft_id="task_2:draft_a", location_relation="distinct", latitude=-41.0, longitude=174.0),
        ], {1989: "occ-a2", 1999: "occ-a2", 2009: "occ-b2", 2020: "occ-b2"})
        rows = read_rows(self.later / "derived_year_locations.jsonl")
        write_jsonl(self.later / "derived_year_locations.jsonl", rows + [{**rows[0], "derived_location_id": "loc:dup", "task_id": "task_2", "parent_evidence_draft_id": "task_2:draft_a", "occupancy_id": "occ-dup", "longitude": 174.0, "latitude": -41.0}])
        self.set_grid(self.later, {1989: "present", 1999: "present", 2009: "present", 2020: "present"}, {1999: "bridge"})
        outputs = []
        for order in ([self.earlier, self.later], [self.later, self.earlier]):
            summary = builder.build_products(order, self.regions)
            features = self.reviewed()
            outputs.append(features)
            self.assert_counts_follow_grid(features, read_rows(self.later / "place_year_states.jsonl"))
            # the bridged year has its point, at the place's location
            self.assertEqual(alive_sites(features, 1999), [FIXTURE_SITE])
            counted = self.records()
            self.assertEqual([f["properties"]["target_year"] for f in counted], [1989, 1999, 2009, 2020])
            self.assertEqual({tuple(f["geometry"]["coordinates"]) for f in counted}, {(174.768, -41.282)})
            # the founding is counted once for the place, from its periods
            self.assertEqual([f["properties"]["target_year"] for f in counted if f["properties"].get("founding_record")], [1989])
            self.assertEqual({f["properties"]["founding_year"] for f in counted}, {1985})
            # only the later bundle's row task is drawn; the duplicate and the earlier periods are not
            self.assertEqual({f["properties"]["export_batch_id"] for f in features}, {"vu-later"})
            self.assertEqual({f["properties"]["task_id"] for f in features}, {"task_1"})
            self.assertEqual(sorted(f["properties"]["occupancy_id"] for f in features if f["properties"]["kind"] == "period"), ["occ-a2", "occ-b2"])
            self.assertEqual(summary["countries"]["VU"]["sibling_task_dropped"], 1)
            self.assertEqual(summary["countries"]["VU"]["counted_place_years"], 4)
        self.assertEqual(outputs[0], outputs[1])

    def test_a_settled_location_on_the_task_pin_follows_the_ruling_unless_a_reviewer_overrode_it(self):
        ruling = {"outcome": "keep_original_point", "original": (174.0, -41.0), "moved": (174.768, -41.282), "accepted": (174.0, -41.0), "pins": [(174.0, -41.0), (174.768, -41.282)], "task_id": "task_1"}
        self.assertEqual(builder.settled_point(self.location, self.period, ruling), ((174.0, -41.0), True))
        self.assertEqual(builder.settled_point({**self.location, "override_longitude": 174.8, "override_latitude": -41.3}, self.period, ruling), ((174.8, -41.3), False))
        self.assertEqual(builder.settled_point(self.location, self.period, {**ruling, "outcome": "uncertain", "accepted": None}), (None, True))
        self.assertEqual(builder.settled_point(self.location, {**self.period, "location_relation": "distinct"}, ruling), ((174.768, -41.282), False))

    def test_a_year_the_grid_does_not_count_has_no_record_and_each_counted_year_stands_at_its_own_point(self):
        # two periods at two points of one site; the grid leaves 2009 uncounted between them
        moved = {"location_relation": "distinct", "latitude": -41.3, "longitude": 174.7}
        self.set_periods(self.earlier, [
            self.community_period("occ-1", "link:aaaaaaaaaaaaaaaa", 0, "1985", "2005", end_reason="moved_within_site"),
            self.community_period("occ-2", "link:aaaaaaaaaaaaaaaa", 1, "1990", "2020-12", **moved),
        ], {1989: "occ-1", 1999: "occ-2", 2009: "occ-2", 2020: "occ-2"})
        self.set_grid(self.earlier, {1989: "present", 1999: "present", 2009: "absent", 2020: "present"})
        builder.build_products([self.earlier], self.regions)
        features = self.reviewed()
        self.assert_counts_follow_grid(features, read_rows(self.earlier / "place_year_states.jsonl"))
        placed = [(f["properties"]["target_year"], f["geometry"]["coordinates"]) for f in self.records()]
        self.assertEqual(placed, [(1989, [174.768, -41.282]), (1999, [174.7, -41.3]), (2020, [174.7, -41.3])])
        self.assertEqual(len([f for f in features if f["properties"]["kind"] == "transition"]), 1)

    def test_a_grid_that_breaks_the_counting_unit_is_refused(self):
        rows = read_rows(self.earlier / "place_year_states.jsonl")
        write_jsonl(self.earlier / "place_year_states.jsonl", rows + rows[:1])
        with self.assertRaisesRegex(ValueError, "two rows for osm:node/9000000001 in 1989"):
            builder.build_products([self.earlier], self.regions, dry_run=True)
        write_jsonl(self.earlier / "place_year_states.jsonl", rows[:1] + [{**row, "task_id": "task_9"} for row in rows[1:]])
        with self.assertRaisesRegex(ValueError, "more than one row task"):
            builder.build_products([self.earlier], self.regions, dry_run=True)
        write_jsonl(self.earlier / "place_year_states.jsonl", rows + [{**rows[0], "site_id": "osm:node/1"}])
        with self.assertRaisesRegex(ValueError, "does not list as active"):
            builder.build_products([self.earlier], self.regions, dry_run=True)
        (self.earlier / "place_year_states.jsonl").unlink()
        with self.assertRaisesRegex(FileNotFoundError, "lacks place_year_states.jsonl"):
            builder.build_products([self.earlier], self.regions, dry_run=True)


if __name__ == "__main__":
    unittest.main()
