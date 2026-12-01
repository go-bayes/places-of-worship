#!/usr/bin/env python3
"""Emit one dated-places feature per reviewer-accepted occupancy.

PR-C of the ruled location-and-occupancy plan (docs/portal-location-and-occupancy-plan.md
section 3.5; build brief docs/development/public-map-occupancy-slider-brief-2026-09-02.md).

Reads one or more materialised Convex export directories (scripts/materialise_convex_export.py)
and merges reviewed occupancy features into each country's apps/regions/<cc>/data/dated_places.geojson,
beside the OpenStreetMap date-tag features that file already carries. Features written by this
script carry source "reviewed_occupancy" and are replaced wholesale on every run; OSM features are
never touched.

An occupancy is accepted when a reviewer has confirmed at least one derived census-year location
that cites it (derived_year_locations.review_state == "reviewer_confirmed"). Overridden and
unconfirmed derivations do not reach the public map.

A reviewer's location ruling (JB, 2026-09-07; convex/lib/locationOutcome.ts) decides where a
revised record's pin stands. The latest accepting decision that carries a `location_outcome` rules
for the whole site: rows that sit on the task's pin (`location_relation == "same_as_task_point"`)
move to the accepted point under `accept_moved_point`, return to the record's original point under
`keep_original_point`, and leave the public map under `uncertain`, because no point stands. Rows
with their own asserted location are untouched. The rebuild reads the ruling; it never infers one
from two points.

An accepted revision with accepted occupancy rows replaces its source task’s whole occupancy set.
Supersession follows explicit source links through accepted revisions, including intermediate
revisions that recorded no periods. A recording-free revision alone retires no occupancy set.

Definition 0.1.7 separates whether worship took place from the period's dates. A card that records
that worship did not take place (the site served other purposes) or that says nothing either way
(the status is unknown) is not a period of worship. This builder draws periods, not years, and it
never counts unknown as in use: such a card is left off the map and counted under
not_worship_dropped. A year the derivation marks unknown is likewise not counted here; only
recorded periods of worship are drawn. Cards entered before 0.1.7 (occupancy_v1) carry no
occurrence and always record worship.

The map is public, so a period is drawn only when its evidence is cleared for publication: a
draft whose own privacy flag, or a current period or claim on it, is not clear has none of its
periods drawn (counted under not_cleared_dropped). A pow-export-bundle.v2 export names each
task's place in place_registry.jsonl; its features carry that site_id, so two places that share
one map point stay two places. A move is drawn between consecutive periods of one community-use
link, never between two communities' periods.

A v2 place is counted by its registry site_id, one row per site_id and target year in
place_year_states.jsonl. Its points follow that grid, not its periods: for each target year the
pooled grid marks present, the file holds exactly one annual record for the site_id, whose
start_year and end_year are that target year, so the map shows the place in exactly the years
the grid counts it and in no other. The record stands at the year's settled location on the row
task's authority draft (the derived location a reviewer confirmed for that year, or the point a
reviewer entered when overriding it), citing one of that draft's public periods of worship. A
counted year with no such location keeps its record with null geometry, so counting distinct
site_id values per year in the file always reproduces the grid. Each record carries the place's
founding_year, the earliest start of its periods, and one record per place (its first with a
point) is marked founding_record, so the map counts a later foundation once per site_id and never
reads a counted year as a founding. Only the row task named by the grid, and the source records
it revises, supply periods; another task registered to the same place draws nothing. Each period
stays in the file as a "period" feature, which carries its own years as period_start_year and
period_end_year and no start_year, so the map never draws it as a second point; transition lines
remain as before.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_REGIONS_ROOT = REPO_ROOT / "apps" / "regions"
SOURCE_TAG = "reviewed_occupancy"
REQUIRED_FILES = ("tasks.jsonl", "site_occupancies.jsonl", "derived_year_locations.jsonl")
V2_CONTRACT = "pow-export-bundle.v2"
LOCATION_OUTCOMES = ("accept_moved_point", "keep_original_point", "uncertain")
# two points closer than this are the same pin (about a decimetre)
SAME_POINT_DEGREES = 1e-6


# Read newline-delimited JSON into a list of dicts; a missing file is an empty list.
def read_jsonl(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


# The year of a partial date (YYYY, YYYY-MM, or YYYY-MM-DD); None for blanks.
def year_of(value: Any) -> int | None:
    if value is None:
        return None
    text = str(value).strip()
    if len(text) < 4 or not text[:4].isdigit():
        return None
    return int(text[:4])


# Year bounds of one occupancy: where its start and end can fall, by the entry mode.
# start_lower/start_upper bound the start; end_lower/end_upper bound the end. A bound the
# mode does not fix is None. end_unknown marks rule 10 (the end is not dated at all).
def occupancy_bounds(row: dict[str, Any]) -> dict[str, int | bool | None]:
    start_mode = row.get("start_mode")
    end_mode = row.get("end_mode")
    bounds: dict[str, int | bool | None] = {
        "start_lower": None,
        "start_upper": None,
        "end_lower": None,
        "end_upper": None,
        "end_unknown": False,
    }
    if start_mode == "known":
        year = year_of(row.get("start_date"))
        bounds["start_lower"] = year
        bounds["start_upper"] = year
    elif start_mode == "between":
        bounds["start_lower"] = year_of(row.get("start_not_earlier_than"))
        bounds["start_upper"] = year_of(row.get("start_not_later_than"))
    elif start_mode == "by":
        bounds["start_upper"] = year_of(row.get("start_not_later_than"))
    if end_mode == "known":
        year = year_of(row.get("end_date"))
        bounds["end_lower"] = year
        bounds["end_upper"] = year
    elif end_mode == "between":
        bounds["end_lower"] = year_of(row.get("end_not_earlier_than"))
        bounds["end_upper"] = year_of(row.get("end_not_later_than"))
    elif end_mode == "after":
        bounds["end_lower"] = year_of(row.get("end_not_earlier_than"))
    elif end_mode == "unknown":
        bounds["end_unknown"] = True
    # still_active leaves every end bound open: the place is presumed to continue
    return bounds


# The public-map predicate reads start_year and end_year. start_year is the earliest possible
# start (so the feature is visible through its start window); end_year is the latest possible
# end. A start no mode dates leaves start_year None and the feature never renders in period mode.
def predicate_years(bounds: dict[str, int | bool | None]) -> tuple[int | None, int | None]:
    start_year = bounds["start_lower"] if bounds["start_lower"] is not None else bounds["start_upper"]
    end_year = bounds["end_upper"]
    return (start_year if isinstance(start_year, int) else None, end_year if isinstance(end_year, int) else None)


# The stable public identifier of the place: the site id when the task carries one, else the task id.
def site_identifier(task: dict[str, Any]) -> str:
    for key in ("candidate_site_id", "matched_current_site_id"):
        value = task.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return str(task.get("task_id") or "")


# the source record named by a revision task, if present
def source_task_of(task: dict[str, Any]) -> str | None:
    context = task.get("source_context")
    report = context.get("issue_report") if isinstance(context, dict) else None
    source = report.get("source_task_id") if isinstance(report, dict) else None
    return source.strip() if isinstance(source, str) and source.strip() else None


# known source ancestors, nearest first; invalid lineage refuses the build
def source_ancestors(task_id: str, tasks: dict[str, dict[str, Any]]) -> list[str]:
    ancestors: list[str] = []
    seen = {task_id}
    country = tasks[task_id].get("country_code")
    source = source_task_of(tasks[task_id])
    while source is not None:
        if source in seen:
            raise ValueError(f"Revision lineage contains a cycle at {source}")
        seen.add(source)
        ancestors.append(source)
        if source not in tasks:
            break
        if tasks[source].get("country_code") != country:
            raise ValueError(f"Revision {task_id} and source {source} are in different countries")
        source = source_task_of(tasks[source])
    return ancestors


# resolve the public site identifier through explicit revision links
def resolved_tasks(tasks: dict[str, dict[str, Any]]) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for task_id, task in tasks.items():
        lineage = [task_id, *source_ancestors(task_id, tasks)]
        root = next(tasks[key] for key in reversed(lineage) if key in tasks)
        out[task_id] = {**task, "candidate_site_id": site_identifier(root)}
    return out


# A [longitude, latitude] pair as floats; None for anything else.
def point_of(value: Any) -> tuple[float, float] | None:
    if not isinstance(value, (list, tuple)) or len(value) < 2:
        return None
    try:
        longitude, latitude = float(value[0]), float(value[1])
    except (TypeError, ValueError):
        return None
    if not (math.isfinite(longitude) and math.isfinite(latitude)):
        return None
    return (longitude, latitude)


# The contributor's pin: the task geometry.
def task_point(task: dict[str, Any]) -> tuple[float, float] | None:
    geometry = task.get("geometry")
    return point_of(geometry.get("coordinates")) if isinstance(geometry, dict) else None


# The record's original point, present only on a revision filed from an existing record.
def original_point(task: dict[str, Any]) -> tuple[float, float] | None:
    context = task.get("source_context")
    report = context.get("issue_report") if isinstance(context, dict) else None
    return point_of(report.get("original_point")) if isinstance(report, dict) else None


def same_point(a: tuple[float, float] | None, b: tuple[float, float] | None) -> bool:
    if a is None or b is None:
        return False
    return abs(a[0] - b[0]) <= SAME_POINT_DEGREES and abs(a[1] - b[1]) <= SAME_POINT_DEGREES


# The key a location ruling is held under: the task's registry site_id when the export names
# one, else its map ref.
def ruling_key(task: dict[str, Any], registry_sites: dict[str, str]) -> str:
    return registry_sites.get(str(task.get("task_id"))) or site_identifier(task)


# The location ruling in force for each site: the latest accepting decision that carries a
# location_outcome, from a revision task that holds the record's original point. Mirrors
# acceptedPoint in convex/lib/locationOutcome.ts: the moved pin under accept_moved_point, the
# original under keep_original_point, and no point at all under uncertain.
def location_rulings(
    tasks: dict[str, dict[str, Any]],
    decisions: list[dict[str, Any]],
    registry_sites: dict[str, str] | None = None,
    v2_task_ids: set[str] | None = None,
) -> dict[str, dict[str, Any]]:
    rulings: dict[str, dict[str, Any]] = {}
    tasks = resolved_tasks(tasks)
    registry_sites = registry_sites or {}
    v2_task_ids = v2_task_ids or set()
    for decision in sorted(decisions, key=lambda d: (d.get("created_at") or 0, str(d.get("review_decision_id") or ""), str(d.get("task_id") or ""))):
        outcome = decision.get("location_outcome")
        if decision.get("decision_status") != "accepted_for_export" or outcome not in LOCATION_OUTCOMES:
            continue
        task = tasks.get(str(decision.get("task_id")))
        if not task:
            continue
        # a v2 task its registry does not list (private, retired, unregistered, or listed by a
        # later bundle) rules nothing: its map ref is not a place's key
        if str(task.get("task_id")) in v2_task_ids and str(task.get("task_id")) not in registry_sites:
            continue
        original = original_point(task)
        moved = task_point(task)
        if original is None or moved is None:
            continue
        accepted = moved if outcome == "accept_moved_point" else original if outcome == "keep_original_point" else None
        ruling = {
            "outcome": outcome,
            "original": original,
            "moved": moved,
            "accepted": accepted,
            "task_id": task.get("task_id"),
            "created_at": decision.get("created_at") or 0,
        }
        # a v2 place is ruled by its registry site_id, so two places at one map point keep
        # their own rulings; a v1 task is ruled by its map ref
        site_id = ruling_key(task, registry_sites)
        current = rulings.get(site_id)
        pins = [original, moved]
        if current is not None:
            previous_pins = current["pins"]
            linked = current["task_id"] in source_ancestors(str(task["task_id"]), tasks)
            if linked or any(same_point(pin, here) for pin in previous_pins for here in pins):
                pins.extend(previous_pins)
        ruling["pins"] = pins
        rulings[site_id] = ruling
    return rulings


# source tasks replaced by accepted recording revisions, including inherited sets through accepted links
def superseded_tasks(
    tasks: dict[str, dict[str, Any]],
    decisions: list[dict[str, Any]],
    recording_task_ids: set[str],
) -> dict[str, str]:
    accepted = {str(d.get("task_id")) for d in decisions if d.get("decision_status") == "accepted_for_export"}
    out: dict[str, str] = {}
    for task_id in sorted(accepted & recording_task_ids & tasks.keys()):
        if source_task_of(tasks[task_id]) == task_id:
            continue
        for source in source_ancestors(task_id, tasks):
            out[source] = task_id
            # an unaccepted intermediate revision cannot retire its own source
            if source not in accepted:
                break
    return out


# a ruling governs rows on its correction chain's pins; independently located rows keep their point
def ruling_applies(row: dict[str, Any], ruling: dict[str, Any] | None) -> bool:
    if ruling is None or row.get("location_relation") != "same_as_task_point":
        return False
    here = point_of([row.get("longitude"), row.get("latitude")])
    return any(same_point(here, pin) for pin in ruling.get("pins", [ruling["original"], ruling["moved"]]))


# The point a row is drawn at once the ruling is read: the row's own point when no ruling
# governs it, the accepted point when one does, and None when the location is ruled uncertain.
def ruled_point(row: dict[str, Any], ruling: dict[str, Any] | None) -> tuple[float, float] | None:
    if not ruling_applies(row, ruling):
        return point_of([row.get("longitude"), row.get("latitude")])
    return ruling["accepted"]


# Religion and denomination for colouring, borrowed from the OSM feature the task matched.
def osm_attributes(task: dict[str, Any], osm_features: dict[str, dict[str, Any]]) -> dict[str, Any]:
    osm_id = task.get("matched_osm_id")
    if osm_id is None:
        return {}
    props = osm_features.get(str(osm_id))
    if not props:
        return {}
    out: dict[str, Any] = {}
    for key in ("religion", "denomination"):
        if props.get(key):
            out[key] = props[key]
    return out


# One point feature for an accepted occupancy row.
def occupancy_feature(
    row: dict[str, Any],
    task: dict[str, Any],
    export_batch_id: str,
    osm_features: dict[str, dict[str, Any]],
    ruling: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    point = ruled_point(row, ruling)
    if point is None:
        return None
    longitude, latitude = point
    bounds = occupancy_bounds(row)
    start_year, end_year = predicate_years(bounds)
    properties: dict[str, Any] = {
        "kind": "occupancy",
        "source": SOURCE_TAG,
        "tier": "accepted",
        "pow_site_id": feature_site_id(row, task),
        "task_id": row.get("task_id"),
        "occupancy_id": row.get("occupancy_id"),
        "segment_index": row.get("segment_index"),
        "name": task.get("name") or "Unnamed place",
        "start_year": start_year,
        "end_year": end_year,
        "location_mode": row.get("location_mode"),
        "cos_lat": round(math.cos(math.radians(float(latitude))), 6),
        "export_batch_id": export_batch_id,
    }
    properties.update(osm_attributes(task, osm_features))
    if ruling_applies(row, ruling):
        properties["location_outcome"] = ruling["outcome"]
        if ruling["task_id"] != row.get("task_id"):
            properties["location_ruled_by_task_id"] = ruling["task_id"]
    for key in ("start_lower", "start_upper", "end_lower", "end_upper"):
        if isinstance(bounds[key], int):
            properties[key] = bounds[key]
    if bounds["end_unknown"]:
        properties["end_unknown"] = True
    if row.get("end_mode") == "still_active" and row.get("still_active_asof"):
        properties["still_active_asof"] = str(row["still_active_asof"])
    if row.get("end_reason"):
        properties["end_reason"] = row["end_reason"]
    radius = row.get("uncertainty_radius_m")
    if isinstance(radius, (int, float)) and radius > 0:
        properties["radius_m"] = radius
    if task.get("matched_osm_id") is not None:
        properties["osm_id"] = task.get("matched_osm_id")
        if task.get("osm_object_type"):
            properties["osm_type"] = task.get("osm_object_type")
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [round(float(longitude), 6), round(float(latitude), 6)]},
        "properties": properties,
    }


# The years a transition between two consecutive occupancies can fall in: the union of the
# first period's end window and the second period's start window.
def transition_years(first: dict[str, int | bool | None], second: dict[str, int | bool | None]) -> tuple[int, int] | None:
    candidates = [
        value
        for value in (first["end_lower"], first["end_upper"], second["start_lower"], second["start_upper"])
        if isinstance(value, int)
    ]
    if not candidates:
        return None
    return (min(candidates), max(candidates))


# Periods whose end is a move to the next period's position: a building moved within its site
# (definition 0.1.6), and rows recorded before 0.1.6, when a relocation continued the same place
# at the next period. A 0.1.6 relocation to a distinct property is never followed by a period
# elsewhere, so it draws no line.
MOVE_END_REASONS = ("moved_within_site", "relocated")


# A dashed-line feature joining a move's two members while the transition is in progress.
def transition_feature(
    first: dict[str, Any],
    second: dict[str, Any],
    task: dict[str, Any],
    export_batch_id: str,
    ruling: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    years = transition_years(occupancy_bounds(first), occupancy_bounds(second))
    if years is None:
        return None
    start = ruled_point(first, ruling)
    end = ruled_point(second, ruling)
    if start is None or end is None:
        return None
    if round(start[0], 6) == round(end[0], 6) and round(start[1], 6) == round(end[1], 6):
        return None
    return {
        "type": "Feature",
        "geometry": {
            "type": "LineString",
            "coordinates": [
                [round(start[0], 6), round(start[1], 6)],
                [round(end[0], 6), round(end[1], 6)],
            ],
        },
        "properties": {
            "kind": "transition",
            "source": SOURCE_TAG,
            "pow_site_id": feature_site_id(first, task),
            "task_id": first.get("task_id"),
            "from_occupancy_id": first.get("occupancy_id"),
            "to_occupancy_id": second.get("occupancy_id"),
            "name": task.get("name") or "Unnamed place",
            "year_lower": years[0],
            "year_upper": years[1],
            "export_batch_id": export_batch_id,
        },
    }


# A row is current when it carries no claim status or is submitted.
def is_current(row: dict[str, Any]) -> bool:
    return row.get("claim_status") in (None, "submitted")


# The evidence drafts whose evidence is not cleared for publication: the draft itself, or a
# current period or claim on it, carries a privacy flag other than clear (the exporter's
# taskIsPrivate). Rows with no privacy flag predate the field and are read as clear. None of
# these drafts' periods is drawn on the public map.
def uncleared_drafts(
    drafts: list[dict[str, Any]],
    occupancies: list[dict[str, Any]],
    claims: list[dict[str, Any]],
) -> set[str]:
    out = {
        str(row.get("evidence_draft_id"))
        for row in drafts
        if row.get("privacy_flag", "clear") != "clear"
    }
    for row in [*occupancies, *claims]:
        if is_current(row) and row.get("privacy_flag", "clear") != "clear":
            out.add(str(row.get("parent_evidence_draft_id")))
    return out


# pow-export-bundle.v2: each task's place in the registry, from the task refs of the active
# places in place_registry.jsonl. a v1 export has no registry, and its features keep the
# task's map ref.
def registry_site_by_task(registry: list[dict[str, Any]]) -> dict[str, str]:
    out: dict[str, str] = {}
    for row in registry:
        if row.get("status") != "active" or not row.get("site_id"):
            continue
        for ref in row.get("refs") or []:
            if isinstance(ref, dict) and ref.get("ref_kind") == "task" and ref.get("ref"):
                out[str(ref["ref"])] = str(row["site_id"])
    return out


# The public identifier a feature carries: the place registry's site_id when the export
# names one, else the task's map ref.
def feature_site_id(row: dict[str, Any], task: dict[str, Any]) -> str:
    registry = row.get("_registry_site_id")
    return str(registry) if registry else site_identifier(task)


# pow-export-bundle.v2: the bundle's place-year grid by site_id. the grid is the unit of
# counting, so a bundle that breaks it is refused: one row per site_id and target year, every
# row for a place the registry lists as active, and one row task per place
def place_year_grid(export_dir: Path, registry: list[dict[str, Any]], export_batch_id: str) -> dict[str, list[dict[str, Any]]]:
    path = export_dir / "place_year_states.jsonl"
    if not path.exists():
        raise FileNotFoundError(f"{export_dir} is a v2 export and lacks place_year_states.jsonl")
    active = {str(row["site_id"]) for row in registry if row.get("site_id") and row.get("status") == "active"}
    grid: dict[str, list[dict[str, Any]]] = defaultdict(list)
    seen: set[tuple[str, int]] = set()
    for row in read_jsonl(path):
        site_id = row.get("site_id")
        year = row.get("target_year")
        if not isinstance(site_id, str) or not site_id or not isinstance(year, int):
            raise ValueError(f"{path} has a row without a site_id and target year")
        if (site_id, year) in seen:
            raise ValueError(f"{path} has two rows for {site_id} in {year}")
        seen.add((site_id, year))
        if site_id not in active:
            raise ValueError(f"{path} has rows for {site_id}, which its registry does not list as active")
        grid[site_id].append({**row, "_export_batch_id": export_batch_id})
    for site_id, rows in grid.items():
        if len({str(row.get("task_id") or "") for row in rows}) != 1:
            raise ValueError(f"{path} names more than one row task for {site_id}")
        rows.sort(key=lambda row: row["target_year"])
    return dict(grid)


# Load one materialised export directory into the pieces the builder needs.
def load_export(export_dir: Path) -> dict[str, Any]:
    missing = [name for name in REQUIRED_FILES if not (export_dir / name).exists()]
    if missing:
        raise FileNotFoundError(f"{export_dir} lacks {', '.join(missing)}")
    manifest_path = export_dir / "export_manifest.json"
    export_batch_id = export_dir.name
    exported_at = 0
    bundle_contract = ""
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        if isinstance(manifest, dict) and manifest.get("export_batch_id"):
            export_batch_id = str(manifest["export_batch_id"])
        if isinstance(manifest, dict):
            exported_at = manifest.get("frozen_at") or manifest.get("created_at") or 0
            bundle_contract = str(manifest.get("bundle_contract") or "")
    occupancies = read_jsonl(export_dir / "site_occupancies.jsonl")
    uncleared = uncleared_drafts(
        read_jsonl(export_dir / "evidence_drafts.jsonl"),
        occupancies,
        read_jsonl(export_dir / "historical_claims.jsonl"),
    )
    registry = read_jsonl(export_dir / "place_registry.jsonl")
    registry_sites = registry_site_by_task(registry)
    # a v2 bundle names its places in the registry: a period whose task the registry does not
    # list under an active place (a private place, a retired one, one not yet registered) is
    # not drawn. a v1 bundle has no registry and keeps its task map refs
    is_v2 = bundle_contract == V2_CONTRACT or (not bundle_contract and (export_dir / "place_registry.jsonl").exists())
    place_years = place_year_grid(export_dir, registry, export_batch_id) if is_v2 else {}
    tagged = []
    for row in occupancies:
        tags: dict[str, Any] = {}
        if str(row.get("parent_evidence_draft_id")) in uncleared:
            tags["_not_cleared"] = True
        if registry_sites.get(str(row.get("task_id"))):
            tags["_registry_site_id"] = registry_sites[str(row.get("task_id"))]
        elif is_v2:
            tags["_not_registered"] = True
        tagged.append({**row, **tags} if tags else row)
    tasks = {row["task_id"]: row for row in read_jsonl(export_dir / "tasks.jsonl") if row.get("task_id")}
    return {
        "export_batch_id": export_batch_id,
        "exported_at": exported_at,
        "is_v2": is_v2,
        # the tasks of a v2 export: a location ruling of one the registry does not list is
        # not applied, so it can never reach a listed place under a shared map ref
        "v2_task_ids": set(tasks) if is_v2 else set(),
        "registry_status": {str(row["site_id"]): str(row.get("status") or "") for row in registry if row.get("site_id")},
        "registry_sites": registry_sites,
        # the counted grid: each active place's place_year_states rows, by site_id
        "place_years": place_years,
        "tasks": tasks,
        "occupancies": tagged,
        "derived_locations": read_jsonl(export_dir / "derived_year_locations.jsonl"),
        # optional: an export made before location rulings existed carries no decisions file
        "review_decisions": read_jsonl(export_dir / "review_decisions.jsonl"),
        # the acceptances that name each task's authority decision, and so its authority draft
        "task_acceptances": read_jsonl(export_dir / "task_acceptances.jsonl"),
    }


# combine task snapshots before applying rulings; overlapping tasks use the latest export
def combine_exports(exports: list[dict[str, Any]]) -> dict[str, Any]:
    snapshots: dict[str, tuple[int, str, dict[str, Any]]] = {}
    fields = ("occupancies", "derived_locations", "review_decisions", "task_acceptances")
    for export in sorted(exports, key=lambda item: (item.get("exported_at", 0), item["export_batch_id"]), reverse=True):
        grouped = {field: defaultdict(list) for field in fields}
        occupancy_tasks = {row.get("occupancy_id"): row.get("task_id") for row in export["occupancies"]}
        for field in fields:
            for row in export[field]:
                task_id = row.get("task_id")
                if task_id is None and field == "derived_locations":
                    # older fixtures can identify a derived location by occupancy alone
                    task_id = occupancy_tasks.get(row.get("occupancy_id"))
                grouped[field][task_id].append(row)
        for task_id, task in export["tasks"].items():
            snapshot = {"task": task, **{field: sorted(grouped[field][task_id], key=lambda row: json.dumps(row, sort_keys=True)) for field in fields}}
            current = snapshots.get(task_id)
            stamp = export.get("exported_at", 0)
            batch = export["export_batch_id"]
            if current is not None and (stamp == current[0] or not stamp or not current[0]) and snapshot != current[2]:
                raise ValueError(f"Conflicting export snapshots for {task_id} need distinct export timestamps")
            if current is None or (stamp, batch) > current[:2]:
                snapshots[task_id] = (stamp, batch, snapshot)
    # pooling (frozen-exports.md): each site_id takes its status from the latest bundle whose
    # registry lists it, so a place a later bundle retires is not drawn from an earlier one
    # Two exports frozen at one moment that both list a site_id are refused, whatever the
    # moment and the order, as poolPlaceYearStates refuses them, so the map never depends on
    # the order the exports are read in.
    pooled_status: dict[str, tuple[Any, str, str]] = {}
    listed_at: dict[tuple[str, Any], str] = {}
    for export in exports:
        stamp = export.get("exported_at", 0)
        batch = export["export_batch_id"]
        for site_id, status in export.get("registry_status", {}).items():
            other = listed_at.setdefault((site_id, stamp), batch)
            if other != batch:
                raise ValueError(f"Two exports frozen at {stamp} both list {site_id}; pool exports with distinct timestamps")
            known = pooled_status.get(site_id)
            if known is None or stamp > known[0]:
                pooled_status[site_id] = (stamp, batch, status)
    batch_registry = {export["export_batch_id"]: export.get("registry_sites", {}) for export in exports}
    v2_batches = {export["export_batch_id"] for export in exports if export.get("is_v2")}
    combined: dict[str, Any] = {"export_batch_id": "", "tasks": {}, "registry_sites": {}, "v2_task_ids": set(), "place_years": {}, **{field: [] for field in fields}}
    # the pooled grid: each site_id's rows come from the bundle that stands for it, and only
    # while that bundle lists it as active, as poolPlaceYearStates pools them
    for export in exports:
        for site_id, rows in export.get("place_years", {}).items():
            winner = pooled_status.get(site_id)
            if winner is not None and winner[1] == export["export_batch_id"] and winner[2] == "active":
                combined["place_years"][site_id] = rows
    for task_id, (_, batch, snapshot) in sorted(snapshots.items()):
        combined["tasks"][task_id] = snapshot["task"]
        if batch in v2_batches:
            combined["v2_task_ids"].add(task_id)
        site_id = batch_registry.get(batch, {}).get(task_id)
        # a v2 place is drawn only from the bundle that stands for it (the latest that lists
        # it) and only while that bundle lists it as active: a task snapshot from an earlier
        # bundle keeps neither its geometry nor its place
        winner = pooled_status.get(site_id) if site_id is not None else None
        retired = site_id is not None and (winner is None or winner[2] != "active" or winner[1] != batch)
        if site_id is not None and not retired:
            combined["registry_sites"][task_id] = site_id
        for field in fields:
            if field != "occupancies":
                combined[field].extend(snapshot[field])
                continue
            for row in snapshot[field]:
                tagged = {**row, "_export_batch_id": batch}
                if retired:
                    tagged["_not_registered"] = True
                combined[field].append(tagged)
    combined["tasks"] = resolved_tasks(combined["tasks"])
    return combined


# definition 0.1.7: whether a period card records worship. a v2 card records occurrence;
# did_not_take_place (other purposes only) and not_stated (unknown) are not worship and are
# never drawn or counted. a v1 card has no occurrence and always records worship
WORSHIP_OCCURRENCE = "took_place"


def records_worship(row: dict[str, Any]) -> bool:
    occurrence = row.get("occurrence")
    return occurrence is None or occurrence == WORSHIP_OCCURRENCE


# add one to a per-reason, per-country count of rows withheld from the map
def count_dropped(dropped: dict[str, dict[str, int]] | None, reason: str, country: str) -> None:
    if dropped is not None:
        counts = dropped.setdefault(reason, {})
        counts[country] = counts.get(country, 0) + 1


# Features per country from one export: accepted occupancy points and their transition lines.
# dropped rows are counted by reason and country: uncertain location or superseded occupancy set
def features_from_export(
    export: dict[str, Any],
    osm_by_country: dict[str, dict[str, dict[str, Any]]],
    dropped: dict[str, dict[str, int]] | None = None,
) -> dict[str, list[dict[str, Any]]]:
    tasks = resolved_tasks(export["tasks"])
    accepted = {
        row.get("occupancy_id")
        for row in export["derived_locations"]
        if row.get("review_state") == "reviewer_confirmed" and row.get("occupancy_id")
    }
    decisions = export.get("review_decisions", [])
    registry_sites = export.get("registry_sites", {})
    rulings = location_rulings(tasks, decisions, registry_sites, export.get("v2_task_ids"))
    by_parent: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in export["occupancies"]:
        if row.get("claim_status") != "submitted" or row.get("occupancy_id") not in accepted:
            continue
        by_parent[str(row.get("parent_evidence_draft_id"))].append(row)
    recording = {str(rows[0].get("task_id")) for rows in by_parent.values()}
    superseded = superseded_tasks(tasks, decisions, recording)
    out: dict[str, list[dict[str, Any]]] = defaultdict(list)
    place_rows: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for rows in by_parent.values():
        rows.sort(key=lambda r: (r.get("segment_index") or 0))
        task = tasks.get(rows[0].get("task_id"))
        if not task:
            continue
        country = str(task.get("country_code") or "").upper()
        if not country:
            continue
        if str(task.get("task_id")) in superseded:
            for _ in rows:
                count_dropped(dropped, "superseded", country)
            continue
        cleared_rows = [row for row in rows if not row.get("_not_cleared")]
        for _ in range(len(rows) - len(cleared_rows)):
            count_dropped(dropped, "not_cleared", country)
        rows = cleared_rows
        registered_rows = [row for row in rows if not row.get("_not_registered")]
        for _ in range(len(rows) - len(registered_rows)):
            count_dropped(dropped, "not_registered", country)
        rows = registered_rows
        worship_rows = [row for row in rows if records_worship(row)]
        for _ in range(len(rows) - len(worship_rows)):
            count_dropped(dropped, "not_worship", country)
        rows = worship_rows
        # a v2 place's points follow its counted grid: its periods are gathered by site_id and
        # drawn below, never one point per period
        site_id = rows[0].get("_registry_site_id") if rows else None
        if site_id:
            place_rows[str(site_id)].extend(rows)
            continue
        osm_features = osm_by_country.get(country, {})
        ruling = rulings.get(ruling_key(task, registry_sites))
        for row in rows:
            feature = occupancy_feature(row, task, row.get("_export_batch_id", export["export_batch_id"]), osm_features, ruling)
            if feature:
                out[country].append(feature)
            elif ruling_applies(row, ruling) and ruling["accepted"] is None:
                count_dropped(dropped, "uncertain", country)
        # a move joins consecutive periods of one community: v2 periods are paired within
        # their community-use link, never across two communities; v1 periods have no link
        by_link: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for row in rows:
            by_link[str(row.get("link_id") or "")].append(row)
        for link_rows in by_link.values():
            for first, second in zip(link_rows, link_rows[1:]):
                if first.get("end_reason") not in MOVE_END_REASONS:
                    continue
                line = transition_feature(first, second, task, first.get("_export_batch_id", export["export_batch_id"]), ruling)
                if line:
                    out[country].append(line)
    place_years = export.get("place_years", {})
    decisions_by_task: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in decisions:
        decisions_by_task[str(row.get("task_id"))].append(row)
    acceptances_by_task: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in export.get("task_acceptances", []):
        acceptances_by_task[str(row.get("task_id"))].append(row)
    for site_id in sorted(set(place_rows) - set(place_years)):
        # an active place with no grid rows (its country has no target years) is not counted
        for row in place_rows[site_id]:
            task = tasks.get(row.get("task_id")) or {}
            count_dropped(dropped, "not_in_grid", str(task.get("country_code") or "").upper())
    for site_id in sorted(place_years):
        grid = place_years[site_id]
        row_task_id = str(grid[0].get("task_id") or "")
        task = tasks.get(row_task_id) or {"task_id": row_task_id}
        country = str(grid[0].get("country_code") or task.get("country_code") or "").upper()
        if not country:
            continue
        # the row task and the source records it revises supply the place's locations; any
        # other task registered to the place is detail of no point
        lineage = {row_task_id, *(source_ancestors(row_task_id, export["tasks"]) if row_task_id in export["tasks"] else [])}
        periods = []
        for row in place_rows.get(site_id, []):
            if str(row.get("task_id")) in lineage:
                periods.append(row)
            else:
                count_dropped(dropped, "sibling_task", country)
        periods.sort(key=lambda r: (str(r.get("task_id")), r.get("segment_index") or 0, str(r.get("occupancy_id"))))
        # a counted year's location is the row task's own: the settled derived location for
        # that year on the task's authority draft, citing one of its public periods of worship
        draft_id = authority_draft_id(decisions_by_task.get(row_task_id, []), acceptances_by_task.get(row_task_id, []))
        usable = {
            str(row.get("occupancy_id")): row
            for row in export["occupancies"]
            if str(row.get("task_id")) == row_task_id
            and draft_id is not None
            and str(row.get("parent_evidence_draft_id")) == draft_id
            and row.get("claim_status") == "submitted"
            and not row.get("_not_cleared")
            and not row.get("_not_registered")
            and str(row.get("_registry_site_id") or "") == site_id
            and records_worship(row)
        }
        located_years = settled_locations(export["derived_locations"], usable, row_task_id, draft_id) if draft_id else {}
        founding_periods = list({str(row.get("occupancy_id")): row for row in [*periods, *usable.values()]}.values())
        out[country].extend(place_features(site_id, grid, periods, task, osm_by_country.get(country, {}), rulings.get(site_id), dropped, country, located_years, founding_periods))
    return out


# the derived-location review states that settle a year's location: a reviewer confirmed the
# derived point or overrode it with their own (convex/lib/placeExport.ts SETTLED)
SETTLED_LOCATION_STATES = ("reviewer_confirmed", "reviewer_overridden")


# the evidence draft carrying one task's current export authority, as exportAuthorityDecision
# in convex/lib/exportEligibility.ts reads it: the decision the task's latest accepted
# acceptance names, or the newest accepted decision when the task has no accepted acceptance.
# None when no accepted decision stands
def authority_draft_id(decisions: list[dict[str, Any]], acceptances: list[dict[str, Any]]) -> str | None:
    def newest(rows: list[dict[str, Any]], key: str) -> list[dict[str, Any]]:
        ordered = sorted(rows, key=lambda row: str(row.get(key) or ""), reverse=True)
        return sorted(ordered, key=lambda row: row.get("created_at") or 0, reverse=True)

    accepted = [row for row in decisions if row.get("decision_status") == "accepted_for_export"]
    named = newest([row for row in acceptances if row.get("outcome") == "accepted"], "acceptance_id")
    if named:
        wanted = named[0].get("review_decision_id")
        authority = next((row for row in accepted if row.get("review_decision_id") == wanted), None)
    else:
        authority = next(iter(newest(accepted, "review_decision_id")), None)
    draft_id = authority.get("evidence_draft_id") if authority else None
    return str(draft_id) if draft_id else None


# the settled location of each target year on one draft, keyed by year: the derived location
# a reviewer confirmed or overrode for that year, whose cited period is one of the draft's
# public periods of worship. a year with several settled locations takes the earliest period's
# (segment, then occupancy and location id), so the choice never depends on read order
def settled_locations(
    locations: list[dict[str, Any]],
    usable: dict[str, dict[str, Any]],
    task_id: str,
    draft_id: str,
) -> dict[int, tuple[dict[str, Any], dict[str, Any]]]:
    chosen: dict[int, tuple[dict[str, Any], dict[str, Any]]] = {}
    candidates = [
        row for row in locations
        if str(row.get("task_id")) == task_id
        and str(row.get("parent_evidence_draft_id")) == draft_id
        and row.get("review_state") in SETTLED_LOCATION_STATES
        and isinstance(row.get("target_year"), int)
    ]
    for row in sorted(candidates, key=lambda r: (
        (usable.get(str(r.get("occupancy_id"))) or {}).get("segment_index") or 0,
        str(r.get("occupancy_id")),
        str(r.get("derived_location_id") or ""),
    )):
        period = usable.get(str(row.get("occupancy_id")))
        if period is not None and row["target_year"] not in chosen:
            chosen[row["target_year"]] = (row, period)
    return chosen


# the point a settled location stands at: a reviewer's override as entered, else the derived
# point, moved by the site's location ruling when the cited period sits on the task's pin
# (None when the ruling leaves no point). returns the point and whether the ruling governed it
def settled_point(location: dict[str, Any], period: dict[str, Any], ruling: dict[str, Any] | None) -> tuple[tuple[float, float] | None, bool]:
    override = point_of([location.get("override_longitude"), location.get("override_latitude")])
    if override is not None:
        return override, False
    derived = {"location_relation": period.get("location_relation"), "longitude": location.get("longitude"), "latitude": location.get("latitude")}
    if ruling_applies(derived, ruling):
        return ruling["accepted"], True
    return point_of([derived["longitude"], derived["latitude"]]), False


# the year a place's worship began, from its periods: the earliest start, never later than
# the first target year the grid counts it in use. None when a period's start is undated,
# since an undated start gives no year the place is known to postdate
def founding_year(periods: list[dict[str, Any]], first_present: int | None) -> int | None:
    starts = [predicate_years(occupancy_bounds(row))[0] for row in periods]
    if not starts or any(start is None for start in starts):
        return None
    earliest = min(start for start in starts if start is not None)
    return earliest if first_present is None else min(earliest, first_present)


# The features of one v2 place: one annual record per target year the grid marks present,
# each period as a "period" detail feature that the map never draws as a point, and the
# transition lines within each community-use link. An annual record's start_year and end_year
# are its target year, so the map shows the place in exactly the years the grid counts it; a
# year with no cleared, settled location keeps its record with null geometry, so counting
# distinct site_id values per year in the file reproduces the grid.
def place_features(
    site_id: str,
    grid: list[dict[str, Any]],
    periods: list[dict[str, Any]],
    task: dict[str, Any],
    osm_features: dict[str, dict[str, Any]],
    ruling: dict[str, Any] | None,
    dropped: dict[str, dict[str, int]] | None,
    country: str,
    located_years: dict[int, tuple[dict[str, Any], dict[str, Any]]],
    founding_periods: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    batch = str(grid[0].get("_export_batch_id") or "")
    located: list[dict[str, Any]] = []
    features: list[dict[str, Any]] = []
    for row in periods:
        if ruled_point(row, ruling) is None:
            if ruling_applies(row, ruling):
                count_dropped(dropped, "uncertain", country)
            continue
        located.append(row)
        detail = occupancy_feature(row, task, row.get("_export_batch_id", batch), osm_features, ruling)
        if detail is not None:
            props = detail["properties"]
            props["kind"] = "period"
            props["period_start_year"] = props.pop("start_year")
            props["period_end_year"] = props.pop("end_year")
            features.append(detail)
    present = [row for row in grid if row.get("status") == "present"]
    founded = founding_year(founding_periods, present[0]["target_year"] if present else None)
    founding_marked = False
    for row in present:
        year = row["target_year"]
        count_dropped(dropped, "place_years_present", country)
        record = annual_record(site_id, year, task, batch, osm_features, ruling, located_years.get(year))
        if record["geometry"] is None:
            count_dropped(dropped, "no_point", country)
        if founded is not None:
            record["properties"]["founding_year"] = founded
            # the later-foundations tier draws and counts a place once, at its first point
            if record["geometry"] is not None and not founding_marked:
                record["properties"]["founding_record"] = True
                founding_marked = True
        features.append(record)
    by_link: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in located:
        by_link[str(row.get("link_id") or "")].append(row)
    for link_rows in by_link.values():
        for first, second in zip(link_rows, link_rows[1:]):
            if first.get("end_reason") not in MOVE_END_REASONS:
                continue
            line = transition_feature(first, second, task, first.get("_export_batch_id", batch), ruling)
            if line:
                features.append(line)
    return features


# The annual record of one counted place-year, at the year's settled location when one is
# cleared and a point stands, else with null geometry. The cited period's own years and
# windows ride along as detail; start_year and end_year are the target year alone.
def annual_record(
    site_id: str,
    year: int,
    task: dict[str, Any],
    export_batch_id: str,
    osm_features: dict[str, dict[str, Any]],
    ruling: dict[str, Any] | None,
    settled: tuple[dict[str, Any], dict[str, Any]] | None,
) -> dict[str, Any]:
    properties: dict[str, Any] = {
        "kind": "occupancy",
        "source": SOURCE_TAG,
        "tier": "accepted",
        "pow_site_id": site_id,
        "task_id": task.get("task_id"),
        "target_year": year,
        "name": task.get("name") or "Unnamed place",
        "start_year": year,
        "end_year": year,
        "export_batch_id": export_batch_id,
    }
    properties.update(osm_attributes(task, osm_features))
    if task.get("matched_osm_id") is not None:
        properties["osm_id"] = task.get("matched_osm_id")
        if task.get("osm_object_type"):
            properties["osm_type"] = task.get("osm_object_type")
    point: tuple[float, float] | None = None
    if settled is not None:
        location, period = settled
        point, ruled = settled_point(location, period, ruling)
        bounds = occupancy_bounds(period)
        period_start, period_end = predicate_years(bounds)
        properties.update({
            "occupancy_id": period.get("occupancy_id"),
            "period_start_year": period_start,
            "period_end_year": period_end,
            "location_mode": location.get("location_mode") or period.get("location_mode"),
        })
        for key in ("start_lower", "start_upper", "end_lower", "end_upper"):
            if isinstance(bounds[key], int):
                properties[key] = bounds[key]
        if bounds["end_unknown"]:
            properties["end_unknown"] = True
        if point_of([location.get("override_longitude"), location.get("override_latitude")]) is not None:
            properties["location_overridden"] = True
        if ruled and ruling is not None:
            properties["location_outcome"] = ruling["outcome"]
            if ruling["task_id"] != period.get("task_id"):
                properties["location_ruled_by_task_id"] = ruling["task_id"]
        radius = next((value for value in (location.get("override_uncertainty_radius_m"), location.get("uncertainty_radius_m"), period.get("uncertainty_radius_m")) if isinstance(value, (int, float))), None)
        if point is not None and radius is not None and radius > 0:
            properties["radius_m"] = radius
    geometry: dict[str, Any] | None = None
    if point is not None:
        longitude, latitude = point
        properties["cos_lat"] = round(math.cos(math.radians(float(latitude))), 6)
        geometry = {"type": "Point", "coordinates": [round(float(longitude), 6), round(float(latitude), 6)]}
    return {"type": "Feature", "geometry": geometry, "properties": properties}


# Read a country's current dated-places file; an absent file is an empty collection.
def load_country_file(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {"type": "FeatureCollection", "features": []}
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("features"), list):
        raise ValueError(f"{path} is not a GeoJSON FeatureCollection")
    return data


# OSM features by osm id, for borrowing religion and denomination.
def osm_index(collection: dict[str, Any]) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for feature in collection.get("features", []):
        props = feature.get("properties") or {}
        if props.get("source") == SOURCE_TAG:
            continue
        if props.get("osm_id") is not None:
            out[str(props["osm_id"])] = props
    return out


# Replace the reviewed tier of a collection with new features; OSM features stay as they were.
def merge_features(collection: dict[str, Any], reviewed: list[dict[str, Any]]) -> dict[str, Any]:
    kept = [f for f in collection.get("features", []) if (f.get("properties") or {}).get("source") != SOURCE_TAG]
    ordered = sorted(reviewed, key=lambda f: (
        f["properties"].get("kind") != "occupancy",
        str(f["properties"].get("pow_site_id")),
        f["properties"].get("segment_index") if f["properties"].get("segment_index") is not None else -1,
        str(f["properties"].get("from_occupancy_id") or ""),
        str(f["properties"].get("kind") or ""),
        f["properties"].get("start_year") if isinstance(f["properties"].get("start_year"), int) else -1,
        str(f["properties"].get("occupancy_id") or ""),
    ))
    return {**collection, "type": "FeatureCollection", "features": kept + ordered}


# Build every country's product from the given exports; returns a per-country summary.
def build_products(export_dirs: list[Path], regions_root: Path, dry_run: bool = False) -> dict[str, Any]:
    exports = [load_export(path) for path in export_dirs]
    countries = sorted({
        str(task.get("country_code") or "").upper()
        for export in exports
        for task in export["tasks"].values()
        if task.get("country_code")
    })
    collections: dict[str, dict[str, Any]] = {}
    osm_by_country: dict[str, dict[str, dict[str, Any]]] = {}
    for country in countries:
        path = regions_root / country.lower() / "data" / "dated_places.geojson"
        collections[country] = load_country_file(path)
        osm_by_country[country] = osm_index(collections[country])
    reviewed: dict[str, list[dict[str, Any]]] = defaultdict(list)
    dropped: dict[str, dict[str, int]] = {}
    combined = combine_exports(exports)
    for country, features in features_from_export(combined, osm_by_country, dropped).items():
        reviewed[country].extend(features)
    summary: dict[str, Any] = {"countries": {}, "dry_run": dry_run}
    for country in countries:
        path = regions_root / country.lower() / "data" / "dated_places.geojson"
        before = collections[country]
        after = merge_features(before, reviewed.get(country, []))
        # drawn points: an annual record with null geometry is counted under
        # counted_place_years_without_point instead
        points = sum(1 for f in reviewed.get(country, []) if f["properties"].get("kind") == "occupancy" and f.get("geometry") is not None)
        records = sum(1 for f in reviewed.get(country, []) if f["properties"].get("kind") == "occupancy" and f.get("geometry") is None)
        lines = sum(1 for f in reviewed.get(country, []) if f["properties"].get("kind") == "transition")
        periods = sum(1 for f in reviewed.get(country, []) if f["properties"].get("kind") == "period")
        entry = {
            "path": str(path.relative_to(REPO_ROOT)) if path.is_relative_to(REPO_ROOT) else str(path),
            "osm_features": len(after["features"]) - points - records - lines - periods,
            "occupancy_features": points,
            "transition_features": lines,
            "total_features": len(after["features"]),
        }
        if dropped.get("uncertain", {}).get(country):
            entry["location_uncertain_dropped"] = dropped["uncertain"][country]
        if dropped.get("superseded", {}).get(country):
            entry["superseded_by_revision_dropped"] = dropped["superseded"][country]
        if dropped.get("not_worship", {}).get(country):
            entry["not_worship_dropped"] = dropped["not_worship"][country]
        if dropped.get("not_cleared", {}).get(country):
            entry["not_cleared_dropped"] = dropped["not_cleared"][country]
        if dropped.get("not_registered", {}).get(country):
            entry["not_registered_dropped"] = dropped["not_registered"][country]
        # v2 places: the periods kept as detail, the present place-years of the pooled grid,
        # those with no reviewed location to draw them at, and the periods of tasks other
        # than a place's row task and the records it revises
        if periods:
            entry["period_features"] = periods
        for key, name in (
            ("place_years_present", "counted_place_years"),
            ("no_point", "counted_place_years_without_point"),
            ("sibling_task", "sibling_task_dropped"),
            ("not_in_grid", "not_in_grid_dropped"),
        ):
            if dropped.get(key, {}).get(country):
                entry[name] = dropped[key][country]
        # the wiring rule (docs/development/temporal-place-layer.md): a product that gains
        # its first feature must be wired in the region config and the portal together
        if not before.get("features") and after["features"]:
            entry["wiring_needed"] = True
        if not dry_run and path.parent.exists():
            path.write_text(json.dumps(after, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
            entry["written"] = True
        elif not path.parent.exists():
            entry["skipped"] = f"no region directory {path.parent}"
        summary["countries"][country] = entry
    return summary


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("export_dirs", nargs="+", type=Path, help="materialised export directories")
    parser.add_argument("--regions-root", type=Path, default=DEFAULT_REGIONS_ROOT, help="apps/regions by default")
    parser.add_argument("--dry-run", action="store_true", help="report what would change without writing")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    summary = build_products(args.export_dirs, args.regions_root, dry_run=args.dry_run)
    print(json.dumps(summary, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
