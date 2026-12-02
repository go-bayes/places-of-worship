#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["mapbox-vector-tile", "pmtiles", "jsonschema"]
# ///
"""Build the v2 public overview tileset and the per-country RA dot archives.

Stages (run all with `all`, or one at a time):

  extract   decode every feature from a zoom of the live places.mbtiles,
            remove tile-buffer duplicates, check the count, write slim NDJSON
  build     run tippecanoe for the overview and for each country
  validate  check counts, sizes, shares and attributes; write the report
  manifest  write the data manifest (schemas/data-manifest.schema.json)

Nothing here reads or writes R2, and the source archive is opened read-only.
See tools/tiles-r2/README.md.
"""

from __future__ import annotations

import argparse
import collections
import concurrent.futures as cf
import gzip
import hashlib
import json
import math
import mmap
import multiprocessing as mp
import os
import random
import re
import shutil
import sqlite3
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

SNAPSHOT = "20260722"
EXPECTED_COUNT = 2_072_349
OVERVIEW_LAYER = "places_overview"
OVERVIEW_ATTRS = ["religion", "denomination", "name", "name:en", "osm_id", "osm_type", "country_code"]
RA_ATTRS = ["religion", "denomination", "name", "osm_id", "osm_type", "country_code"]
CC_RE = re.compile(r"^[A-Za-z]{2}$")
SHARE_FLOOR = 0.005  # religions above this share of the input are compared
SHARE_TOLERANCE_PP = 0.3
Z0_LIMIT_BYTES = 250_000

OVERVIEW_FLAGS = ["-Z0", "-z5", "--drop-fraction-as-needed", "-M", "250000", "-l", OVERVIEW_LAYER]
# the overview is built in three parts and joined: z2-5 as briefed, and z0 and z1 each from a religion-stratified
# uniform sample, because z0 and z1 have one and four tiles and drop fractions applied along the spatial index
# shift the religion shares by more than the tolerance (0.449 pp at z1, 1.8 pp at z0 measured with the briefed
# flags alone)
OVERVIEW_PART_FLAGS = ["--drop-fraction-as-needed", "-M", "250000", "-l", OVERVIEW_LAYER]
def overview_uniform_flags(zoom):
    return [f"-Z{zoom}", f"-z{zoom}", "-r1", "--no-feature-limit", "--no-tile-size-limit", "-l", OVERVIEW_LAYER]


Z1_SEED = 20260722
UNIFORM_TARGET_MAX_BYTES = (215_000, 245_000)
RA_FLAGS = ["-Z3", "-z7", "-r1", "--no-feature-limit", "--no-tile-size-limit", "-l", OVERVIEW_LAYER]


# ---------------------------------------------------------------- extract

def _tile_to_lonlat(z, x, y, px, py, extent):
    n = 2 ** z
    lon = (x + px / extent) / n * 360.0 - 180.0
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + py / extent) / n))))
    return lon, lat


def _extract_chunk(args):
    """Decode a list of (z, col, tms_row) tiles; return slim records.

    A record is (inside, edge, lon, lat, props, tile) where props holds only the
    attributes the source feature has. inside means the point lies in the
    tile proper (0 <= x < extent, 0 <= y < extent); edge means it lies on
    the far edge of the tile buffer's inner boundary (x or y equal to
    extent), where tippecanoe sometimes keeps it in the lower-numbered
    tile only.
    """
    import mapbox_vector_tile

    src, layer, tiles = args
    db = sqlite3.connect(f"file:{src}?mode=ro", uri=True)
    out = []
    for z, col, row in tiles:
        data = db.execute(
            "select tile_data from tiles where zoom_level=? and tile_column=? and tile_row=?",
            (z, col, row),
        ).fetchone()[0]
        try:
            data = gzip.decompress(data)
        except OSError:
            pass
        decoded = mapbox_vector_tile.decode(data, default_options={"y_coord_down": True})
        lyr = decoded.get(layer)
        if not lyr:
            continue
        extent = lyr["extent"]
        y = (1 << z) - 1 - row
        for f in lyr["features"]:
            p = f["properties"]
            px, py = f["geometry"]["coordinates"]
            inside = 0 <= px < extent and 0 <= py < extent
            edge = (not inside) and 0 <= px <= extent and 0 <= py <= extent
            if not (inside or edge):
                continue
            lon, lat = _tile_to_lonlat(z, col, y, px, py, extent)
            props = {k: p[k] for k in ("religion", "denomination", "name", "osm_id", "osm_type", "country_code") if k in p}
            if "country" in p:
                props["_country"] = p["country"]
            name_en = p.get("name:en")
            if name_en is None:
                tags = p.get("tags_raw")
                if tags and "name:en" in tags:
                    try:
                        name_en = json.loads(tags).get("name:en")
                    except ValueError:
                        name_en = None
            if name_en:
                props["name:en"] = name_en
            out.append((inside, edge, lon, lat, props, (z, col, row)))
    return out


def _tile_list(src, zoom):
    db = sqlite3.connect(f"file:{src}?mode=ro", uri=True)
    return db.execute(
        "select zoom_level, tile_column, tile_row from tiles where zoom_level=? order by tile_column, tile_row",
        (zoom,),
    ).fetchall()


def _point_key(lon, lat, props):
    # lon 180 and lon -180 are the same meridian: the east edge of the last tile column and the west edge of the
    # first are one point (at z6 a far-edge point of a Fijian church was otherwise counted twice)
    lon = round(lon, 7)
    if lon >= 180.0:
        lon -= 360.0
    return (lon, round(lat, 7), props.get("osm_type"), props.get("osm_id"), props.get("name"),
            props.get("religion"), props.get("denomination"), props.get("country_code"), props.get("_country"))


def _feature_line(lon, lat, props, attrs):
    p = {k: props[k] for k in attrs if k in props}
    return json.dumps(
        {"type": "Feature", "properties": p,
         "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]}},
        ensure_ascii=False, separators=(",", ":"),
    ) + "\n"


def _sort_key(rec):
    return tuple("" if v is None else str(v) for v in _point_key(*rec[:3]))


def _attr_key(props):
    return (props.get("osm_type"), props.get("osm_id"), props.get("name"), props.get("religion"),
            props.get("denomination"), props.get("country_code"), props.get("_country"))


def _collect(src, layer, zoom, jobs):
    """Decode every feature at one zoom and return (kept, report).

    Every point lies in exactly one tile proper, so counting the features
    inside the tiles proper removes the tile-buffer duplicates. Points on a
    tile's far edge (x or y equal to the extent) are kept from the buffer
    only when the tile proper of the neighbour does not hold them: for each
    point key the number added is the largest number of occurrences in any
    single tile's far edge minus the number already held in tile propers, so
    coincident points on an edge are not collapsed. kept is sorted, so the
    order does not depend on how the pool schedules chunks."""
    t0 = time.time()
    tiles = _tile_list(src, zoom)
    print(f"extract: {len(tiles)} tiles at z{zoom} from {src}", flush=True)
    chunks = [(src, layer, tiles[i:i + 100]) for i in range(0, len(tiles), 100)]
    core = []
    edge_first = {}
    edge_in_tile = collections.Counter()
    raw_rows = 0
    with mp.Pool(jobs) as pool:
        for n, rows in enumerate(pool.imap_unordered(_extract_chunk, chunks), 1):
            for inside, is_edge, lon, lat, props, tile in rows:
                raw_rows += 1
                if inside:
                    core.append((lon, lat, props))
                else:
                    k = _point_key(lon, lat, props)
                    edge_first.setdefault(k, (lon, lat, props))
                    edge_in_tile[(k, tile)] += 1
            if n % 100 == 0:
                print(f"  chunks {n}/{len(chunks)} core {len(core)}", flush=True)
    core_count = collections.Counter(_point_key(*r) for r in core)
    edge_max = {}
    for (k, _tile), c in edge_in_tile.items():
        edge_max[k] = max(edge_max.get(k, 0), c)
    edge_added = []
    for k, m in edge_max.items():
        for _ in range(max(0, m - core_count.get(k, 0))):
            edge_added.append(edge_first[k])
    kept = core + edge_added
    kept.sort(key=_sort_key)
    report = {
        "zoom": zoom, "tiles": len(tiles), "rows_decoded_in_tile_or_edge": raw_rows,
        "features_in_tile_proper": len(core), "edge_points_added": len(edge_added),
        "unique": len(kept),
        "edge_points_added_detail": [
            {"lon": round(lon, 6), "lat": round(lat, 6), "osm_type": p.get("osm_type"), "osm_id": p.get("osm_id"),
             "name": p.get("name"), "religion": p.get("religion")}
            for lon, lat, p in edge_added[:50]],
        "seconds": round(time.time() - t0, 1),
    }
    return kept, report


def _source_info(src):
    """Byte hash, size and the metadata table of the source archive (read-only)."""
    h = hashlib.sha256()
    with open(src, "rb") as fh:
        for blk in iter(lambda: fh.read(1 << 24), b""):
            h.update(blk)
    db = sqlite3.connect(f"file:{src}?mode=ro", uri=True)
    meta = dict(db.execute("select name, value from metadata").fetchall())
    return {"path": src, "bytes": Path(src).stat().st_size, "sha256": h.hexdigest(), "metadata": meta}


AUDIT_TOLERANCE_DEG = 0.003  # source-zoom quantisation is at most about 0.0014 degrees at z6; two zooms differ by less


def _pair_points(a_pts, b_pts, tol, period):
    """Pair points of a_pts with distinct points of b_pts within tol, in both coordinates.

    Points are (x, y); x is taken modulo period (360 for degrees, the world width for tile-grid units),
    y is not wrapped. The pairing is a maximum bipartite matching (greedy first, then augmenting paths),
    so quantisation cannot produce a false mismatch inside a cluster of identical places, and a point
    absent from b_pts cannot be paired with a copy that another point already uses. Returns match_a,
    the index in b_pts paired with each a point, or -1."""
    na, nb = len(a_pts), len(b_pts)
    match_a = [-1] * na
    if na == 0 or nb == 0:
        return match_a

    def close(p, q):
        d = abs(p[0] - q[0]) % period
        return min(d, period - d) <= tol and abs(p[1] - q[1]) <= tol

    if na == 1 and nb == 1:
        if close(a_pts[0], b_pts[0]):
            match_a[0] = 0
        return match_a
    ncell = max(1, int(math.ceil(period / tol)))

    def cell(pt):
        return int((pt[0] % period) // tol) % ncell, int(math.floor(pt[1] / tol))

    grid = collections.defaultdict(list)
    for j, pt in enumerate(b_pts):
        grid[cell(pt)].append(j)
    adj = []
    for pt in a_pts:
        cx, cy = cell(pt)
        near = set()
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in grid.get(((cx + dx) % ncell, cy + dy), ()):
                    if close(pt, b_pts[j]):
                        near.add(j)
        adj.append(sorted(near))
    match_b = [-1] * nb
    for i in range(na):
        for j in adj[i]:
            if match_b[j] < 0:
                match_b[j], match_a[i] = i, j
                break
    for i in range(na):
        if match_a[i] >= 0:
            continue
        # breadth-first search for an augmenting path from the unmatched point i
        parent, seen_b = {}, set()
        queue = collections.deque([i])
        found = None
        while queue and found is None:
            u = queue.popleft()
            for j in adj[u]:
                if j in seen_b:
                    continue
                seen_b.add(j)
                parent[j] = u
                if match_b[j] < 0:
                    found = j
                    break
                queue.append(match_b[j])
        if found is None:
            continue
        j = found
        while True:
            u = parent[j]
            prev = match_a[u]
            match_a[u], match_b[j] = j, u
            if u == i:
                break
            j = prev
    return match_a


def _match_coordinates(a_pts, b_pts, tol=AUDIT_TOLERANCE_DEG):
    """Number of (lon, lat) points of a_pts with no distinct partner in b_pts within tol degrees,
    longitude taken modulo 360."""
    return sum(1 for m in _pair_points(a_pts, b_pts, tol, 360.0) if m < 0)


def _coordinate_audit(kept, other, tol=AUDIT_TOLERANCE_DEG):
    """Match the coordinates of the two extractions within every attribute group.

    Returns (groups, occurrences, unmatched_occurrences, groups_with_unmatched, examples) where examples
    are (group size, unmatched count, lon, lat of the first unmatched point) with no attribute values."""
    ga = collections.defaultdict(list)
    gb = collections.defaultdict(list)
    for lon, lat, p in kept:
        ga[_attr_key(p)].append((lon, lat))
    for lon, lat, p in other:
        gb[_attr_key(p)].append((lon, lat))
    groups = occurrences = unmatched = bad_groups = 0
    examples = []
    for k, pa in ga.items():
        pb = gb.get(k, [])
        groups += 1
        occurrences += len(pa)
        u = _match_coordinates(pa, pb, tol)
        if u:
            unmatched += u
            bad_groups += 1
            if len(examples) < 10:
                examples.append({"group_size": len(pa), "unmatched": u})
    return groups, occurrences, unmatched, bad_groups, examples


def _audit(kept, kept_report, src, layer, a):
    """Compare the feature multiset at the extraction zoom with an independent zoom.

    The two zooms quantise coordinates differently and place tile edges at
    different points. Agreement of the attribute multisets (osm key, name,
    religion, denomination, country; with multiplicities) and, within every
    attribute group of any size, of the coordinate multisets (paired within
    0.003 degrees, longitude taken modulo 360) shows that the extraction holds
    the same features at the same places, not only the same number. A group
    whose members lie within the tolerance of one another cannot be told apart
    by location; the audit tests only displacements beyond it."""
    other, other_report = _collect(src, layer, a.audit_zoom, a.jobs)
    ca = collections.Counter(_attr_key(p) for _, _, p in kept)
    cb = collections.Counter(_attr_key(p) for _, _, p in other)
    only_a = ca - cb
    only_b = cb - ca
    groups, occ, unmatched, bad_groups, examples = _coordinate_audit(kept, other)
    return {
        "audit_zoom": a.audit_zoom, "audit_zoom_unique": len(other),
        "audit_zoom_report": {k: v for k, v in other_report.items() if k != "edge_points_added_detail"},
        "attribute_multiset_equal": not only_a and not only_b,
        "occurrences_only_at_extraction_zoom": sum(only_a.values()),
        "occurrences_only_at_audit_zoom": sum(only_b.values()),
        "attribute_groups_differing": len(set(only_a) | set(only_b)),
        "coordinate_tolerance_degrees": AUDIT_TOLERANCE_DEG,
        "coordinate_groups_compared": groups,
        "coordinate_occurrences_compared": occ,
        "coordinate_occurrences_unmatched": unmatched,
        "coordinate_groups_with_unmatched": bad_groups,
        "coordinate_unmatched_group_examples": examples,
        "distinct_attribute_keys": len(ca),
        "keys_occurring_more_than_once": sum(1 for c in ca.values() if c > 1),
        "occurrences_in_repeated_groups": sum(c for c in ca.values() if c > 1),
    }


def cmd_extract(a):
    """See _collect for the deduplication rule. The source has no usable unique
    key: 701,349 features carry no osm_id, osm_type or id, and five osm keys
    occur twice at identical coordinates in the source itself. The count and
    the cross-zoom audit are the tests; either failing stops the build."""
    work = Path(a.work)
    work.mkdir(parents=True, exist_ok=True)
    src = str(Path(a.source).resolve())
    t0 = time.time()
    kept, rep = _collect(src, a.source_layer, a.zoom, a.jobs)
    total = len(kept)
    osm_keys = collections.Counter((p["osm_type"], p["osm_id"]) for _, _, p in kept if "osm_id" in p)
    keyless = sum(1 for _, _, p in kept if "osm_id" not in p)
    dup_osm_keys = sum(1 for v in osm_keys.values() if v > 1)
    report = {
        "source": _source_info(src), **rep,
        "expected": EXPECTED_COUNT,
        "dedup_rule": "keep a feature only from the tile whose proper area holds it; add far-edge points no tile holds "
                      "(per key, the largest single-tile far-edge multiplicity minus the tile-proper count)",
        "features_with_osm_key": sum(osm_keys.values()), "features_without_osm_key": keyless,
        "osm_keys_occurring_more_than_once": dup_osm_keys,
        "seconds": round(time.time() - t0, 1),
    }
    if a.audit_zoom is not None and a.audit_zoom >= 0:
        report["audit"] = _audit(kept, rep, src, a.source_layer, a)
    (work / "extract-report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps({k: v for k, v in report.items() if k not in ("source", "edge_points_added_detail")}), flush=True)
    if total != EXPECTED_COUNT:
        print(f"extract: STOP. count {total} vs expected {EXPECTED_COUNT}. "
              "Try --zoom 6, 14 or 18 and investigate before building.", file=sys.stderr)
        sys.exit(3)
    au = report.get("audit")
    if au and not (au["attribute_multiset_equal"] and au["coordinate_occurrences_unmatched"] == 0):
        print("extract: STOP. the feature multiset at the extraction zoom differs from the audit zoom; "
              "see extract-report.json.", file=sys.stderr)
        sys.exit(3)

    by_religion = collections.Counter()
    by_country = collections.Counter()
    country_attr_only = collections.Counter()
    invalid_cc = collections.Counter()
    name_en_count = 0
    ra_country: dict[str, list] = collections.defaultdict(list)
    ra_keys: dict[str, collections.Counter] = collections.defaultdict(collections.Counter)
    ra_religion: dict[str, collections.Counter] = collections.defaultdict(collections.Counter)
    ra_excluded = 0
    slim_path = work / "slim.ndjson"
    sha = hashlib.sha256()
    with slim_path.open("w", encoding="utf-8") as fh:
        for lon, lat, props in kept:
            line = _feature_line(lon, lat, props, OVERVIEW_ATTRS)
            fh.write(line)
            sha.update(line.encode("utf-8"))
            by_religion[props.get("religion", "(missing)")] += 1
            name_en_count += "name:en" in props
            cc = props.get("country_code")
            alt = props.get("_country")
            if cc is not None and CC_RE.match(cc):
                eff = cc.upper()
                by_country[eff] += 1
            else:
                invalid_cc[cc if cc is not None else "(absent)"] += 1
                if alt is not None and CC_RE.match(str(alt)):
                    country_attr_only[str(alt).upper()] += 1
                    eff = str(alt).upper() if a.country_routing == "fallback" else None
                else:
                    eff = None
            if eff:
                ra_country[eff].append(_feature_line(lon, lat, props, RA_ATTRS))
                if "osm_id" in props:
                    ra_keys[eff][(props["osm_type"], props["osm_id"])] += 1
                ra_religion[eff][props.get("religion")] += 1
            else:
                ra_excluded += 1

    cdir = work / "country-ndjson"
    if cdir.exists():
        shutil.rmtree(cdir)
    cdir.mkdir()
    for cc, lines in ra_country.items():
        (cdir / f"{cc.lower()}.ndjson").write_text("".join(lines), encoding="utf-8")
    by_ra = {cc: len(v) for cc, v in sorted(ra_country.items())}

    stats = {
        "total": total, "slim_sha256": sha.hexdigest(),
        "name_en_features": name_en_count,
        "name_en_note": ("name:en found in tags_raw and kept" if name_en_count
                         else "name:en is absent from attributes and tags_raw; omitted"),
        "by_religion": dict(by_religion.most_common()),
        "by_country_code": dict(sorted(by_country.items())),
        "country_routing": a.country_routing,
        "by_country": by_ra,
        "osm_keys_by_country": {cc: len(ra_keys[cc]) for cc in sorted(by_ra)},
        "osm_key_occurrences_by_country": {cc: sum(ra_keys[cc].values()) for cc in sorted(by_ra)},
        "osm_keys_repeated_by_country": {cc: sum(1 for v in ra_keys[cc].values() if v > 1) for cc in sorted(by_ra) if any(v > 1 for v in ra_keys[cc].values())},
        "religion_by_country": {cc: {str(k): v for k, v in sorted(ra_religion[cc].items(), key=lambda kv: str(kv[0]))} for cc in sorted(by_ra)},
        "countries": len(by_ra),
        "no_valid_country_code_count": sum(invalid_cc.values()),
        "no_valid_country_code_values": dict(invalid_cc.most_common(20)),
        "no_valid_country_code_but_country_attribute": sum(country_attr_only.values()),
        "no_valid_country_code_but_country_attribute_by_country": dict(sorted(country_attr_only.items())),
        "excluded_from_every_ra_archive": ra_excluded,
    }
    stats["slim_sha256_note"] = "sha256 of slim.ndjson, the overview input; the file is sorted, so the digest is stable"
    (work / "input-stats.json").write_text(json.dumps(stats, indent=2, ensure_ascii=False) + "\n")
    print(f"extract: wrote {slim_path} ({total} features), {len(by_ra)} country files, "
          f"{ra_excluded} in no per-country archive", flush=True)


# ------------------------------------------------------------------ build

def _run(cmd, log):
    t0 = time.time()
    with open(log, "w") as lf:
        lf.write(" ".join(cmd) + "\n")
        lf.flush()
        rc = subprocess.run(cmd, stdout=lf, stderr=subprocess.STDOUT).returncode
    return rc, round(time.time() - t0, 1)


def _stratified_sample(src, dst, fraction, seed):
    """Write a seeded sample of an NDJSON feature file, keeping round(fraction * n) of each religion."""
    rows = collections.defaultdict(list)
    with open(src, encoding="utf-8") as fh:
        for i, line in enumerate(fh):
            rows[json.loads(line)["properties"].get("religion")].append(i)
    chosen = set()
    for rel in sorted(rows, key=str):
        idx = rows[rel]
        k = round(len(idx) * fraction)
        chosen.update(random.Random(f"{seed}:{rel}").sample(idx, k))
    n = 0
    with open(src, encoding="utf-8") as fh, open(dst, "w", encoding="utf-8") as out:
        for i, line in enumerate(fh):
            if i in chosen:
                out.write(line)
                n += 1
    return n


def _max_tile_bytes(path):
    from pmtiles.reader import MmapSource, Reader, all_tiles

    with open(path, "rb") as fh:
        return max((len(d) for _, d in all_tiles(MmapSource(fh))), default=0)


def cmd_build(a):
    work, out = Path(a.work), Path(a.work) / "out"
    out.mkdir(exist_ok=True)
    logs = work / "logs"
    logs.mkdir(exist_ok=True)
    tmp = work / "tmp"
    tmp.mkdir(exist_ok=True)
    version = subprocess.run(["tippecanoe", "--version"], capture_output=True, text=True)
    version = (version.stdout + version.stderr).strip()
    commands = {}

    ov = out / f"places-overview-v2-{SNAPSHOT}.pmtiles"
    parts = work / "overview-parts"
    parts.mkdir(exist_ok=True)
    slim = str(work / "slim.ndjson")
    ov_cmds = []

    def tip(name, extra, src):
        o = parts / name
        c = ["tippecanoe", *extra, "--force", "--temporary-directory", str(tmp), "-o", str(o), src]
        ov_cmds.append(" ".join(_public_args(c, [(work, "<work>")])))
        print("build overview part:", " ".join(c), flush=True)
        rc, secs = _run(c, logs / f"overview-{name}.log")
        print(f"overview part {name} rc={rc} {secs}s", flush=True)
        if rc:
            sys.exit(rc)
        return o

    z25 = tip("z2-5.pmtiles", ["-Z2", "-z5", *OVERVIEW_PART_FLAGS], slim)

    # z0 and z1: a seeded sample, stratified by religion, thinned to one global fraction so every religion keeps
    # its share; the fraction is adjusted until the largest tile is under the cap
    def uniform_part(zoom, frac):
        trace = []
        for attempt in range(8):
            sample = parts / f"z{zoom}-sample.ndjson"
            kept_n = _stratified_sample(slim, sample, frac, Z1_SEED)
            o = tip(f"z{zoom}.pmtiles", overview_uniform_flags(zoom), str(sample))
            mx = _max_tile_bytes(o)
            trace.append({"fraction": round(frac, 6), "points": kept_n, "max_tile_bytes": mx})
            print(f"z{zoom} attempt {attempt}: fraction {frac:.5f}, {kept_n} points, max tile {mx} bytes", flush=True)
            lo, hi = UNIFORM_TARGET_MAX_BYTES
            if lo <= mx <= hi:
                return o, trace
            frac *= (lo + hi) / 2 / mx
            ov_cmds.pop()
        print(f"build: z{zoom} fraction did not settle", file=sys.stderr)
        sys.exit(4)

    z0, z0_trace = uniform_part(0, 0.0050)
    z1, uniform_trace = uniform_part(1, 0.0075)
    uniform_trace = {"z0": z0_trace, "z1": uniform_trace}
    cmd = ["tile-join", "-pk", "-f", "-o", str(ov), str(z0), str(z1), str(z25)]
    ov_cmds.append(" ".join(_public_args(cmd, [(work, "<work>")])))
    print("join overview:", " ".join(cmd), flush=True)
    rc, secs = _run(cmd, logs / "overview-join.log")
    print(f"overview join rc={rc} {secs}s", flush=True)
    if rc:
        sys.exit(rc)
    commands[ov.name] = ov_cmds

    files = sorted((work / "country-ndjson").glob("*.ndjson"), key=lambda p: -p.stat().st_size)

    def one(p):
        cc = p.stem
        o = out / f"ra-dots-{cc}-{SNAPSHOT}.pmtiles"
        td = tmp / cc
        td.mkdir(exist_ok=True)
        c = ["tippecanoe", *RA_FLAGS, "--force", "--temporary-directory", str(td), "-o", str(o), str(p)]
        rc, secs = _run(c, logs / f"ra-dots-{cc}.log")
        shutil.rmtree(td, ignore_errors=True)
        return o.name, " ".join(_public_args(c, [(work, "<work>")])), rc, secs

    failed = []
    with cf.ThreadPoolExecutor(a.jobs) as ex:
        for name, c, rc, secs in ex.map(one, files):
            commands[name] = c
            if rc:
                failed.append(name)
            print(f"{name} rc={rc} {secs}s", flush=True)
    (work / "build-info.json").write_text(json.dumps(
        {"tippecanoe": version, "commands": commands, "overview_uniform_calibration": uniform_trace,
         "built_at": datetime.now(timezone.utc).isoformat()},
        indent=2) + "\n")
    if failed:
        print("build: failed:", failed, file=sys.stderr)
        sys.exit(4)


# --------------------------------------------------------------- validate

def _norm(v):
    """A property as compared between the expected NDJSON and a decoded tile: whole floats become ints."""
    if isinstance(v, float) and v.is_integer():
        return int(v)
    return v


def _occ_key(p):
    """The attribute tuple of a tile feature or an NDJSON feature, over the RA attributes."""
    return tuple(_norm(p.get(k)) for k in RA_ATTRS)


def _decode_tile(args):
    import mapbox_vector_tile

    z, x, y, data, compressed, want_keys = args
    if compressed:
        data = gzip.decompress(data)
    d = mapbox_vector_tile.decode(data, default_options={"y_coord_down": True})
    layers = list(d)
    religion, cc_counts = collections.Counter(), collections.Counter()
    attrs, core, pts_seen = set(), 0, set()
    core_keys = collections.Counter()
    occ_buf, occ_core = collections.defaultdict(list), collections.Counter()
    for lname, lyr in d.items():
        ext = lyr["extent"]
        world = (1 << z) * ext
        for f in lyr["features"]:
            g = f["geometry"]
            # a MultiPoint holds one point and its wrapped copy near the
            # antimeridian, or coincident points; count each point in its tile proper
            pts = g["coordinates"] if g["type"] == "MultiPoint" else [g["coordinates"]]
            p = f["properties"]
            attrs.update(p.keys())
            if want_keys and p.get("osm_id") is not None:
                pts_seen.add((p.get("osm_type"), p.get("osm_id")))
            ak = _occ_key(p) if want_keys else None
            raw_seen = {}
            for px, py in pts:
                inside = 0 <= px < ext and 0 <= py < ext
                if want_keys:
                    # position on the zoom's integer grid, longitude modulo the world width: a copy of a point
                    # in a neighbour's buffer, or across the antimeridian, has the same position. A MultiPoint
                    # also holds a point's wrapped copy, which has the same position at a different raw
                    # longitude and is not a second occurrence; coincident points share the raw position too
                    raw = x * ext + int(round(px))
                    pos = (raw % world, y * ext + int(round(py)))
                    if raw_seen.setdefault(pos, raw) == raw and not inside:
                        occ_buf[ak].append(pos)
                    if inside:
                        # the proper-area copy counts as held, whichever copy came first
                        occ_core[(ak, pos)] += 1
                if inside:
                    core += 1
                    religion[p.get("religion")] += 1
                    cc_counts[p.get("country_code")] += 1
                    if want_keys and p.get("osm_id") is not None:
                        core_keys[(p.get("osm_type"), p.get("osm_id"))] += 1
    return z, layers, core, religion, cc_counts, attrs, pts_seen, core_keys, (x, y), dict(occ_buf), occ_core


def _open_pm(path):
    from pmtiles.reader import MmapSource, Reader, all_tiles, Compression

    fh = open(path, "rb")
    src = MmapSource(fh)
    r = Reader(src)
    h = r.header()
    return fh, src, r, h, all_tiles, Compression


def _archive_scan(path, decode_zooms, want_keys=False, pool=None, sample_sizes=False):
    """Walk an archive: tile bytes per zoom, and decoded core counts at some zooms."""
    fh, src, r, h, all_tiles, Compression = _open_pm(path)
    compressed = h["tile_compression"] == Compression.GZIP
    sizes = collections.defaultdict(list)
    jobs = []
    seen = set()
    for (z, x, y), data in all_tiles(src):
        if (z, x, y) in seen:
            continue
        seen.add((z, x, y))
        sizes[z].append(len(data))
        if z in decode_zooms:
            jobs.append((z, x, y, bytes(data), compressed, want_keys))
    res = collections.defaultdict(lambda: {"core": 0, "religion": collections.Counter(),
                                           "cc": collections.Counter(), "keys": set(),
                                           "core_keys": collections.Counter(),
                                           "occ_buf": {}, "occ_core": collections.Counter()})
    attrs, layers = set(), set()
    it = pool.imap_unordered(_decode_tile, jobs, chunksize=4) if pool else map(_decode_tile, jobs)
    for z, lys, core, rel, cc, at, pts_seen, core_keys, tile, occ_buf, occ_core in it:
        e = res[z]
        # the points each tile holds outside its proper area, kept per tile: copies of one point in
        # neighbouring buffers are rounded separately, and the largest count in any one tile is the
        # number of distinct points there
        e["occ_buf"][tile] = occ_buf
        e["occ_core"].update(occ_core)
        e["core_keys"].update(core_keys)
        e["core"] += core
        e["religion"].update(rel)
        e["cc"].update(cc)
        e["keys"] |= pts_seen
        attrs |= at
        layers |= set(lys)
    meta = r.metadata()
    fh.close()
    size_tbl = {z: {"tiles": len(v), "max_bytes": max(v), "mean_bytes": round(sum(v) / len(v)),
                    "total_bytes": sum(v)} for z, v in sorted(sizes.items())}
    return {"header_min_zoom": h["min_zoom"], "header_max_zoom": h["max_zoom"], "sizes": size_tbl,
            "decoded": res, "attributes": sorted(attrs), "layers": sorted(layers), "metadata": meta}


RA_ZOOMS = (3, 4, 5, 6, 7)


def _expected_occurrences(ndjson_path):
    """One country's NDJSON, the file its archive was built from: the occurrence multiset (attribute
    tuples over the RA attributes) and, per attribute tuple, the (lon, lat) of each occurrence."""
    occ = collections.Counter()
    pts = collections.defaultdict(list)
    if ndjson_path is None or not Path(ndjson_path).exists():
        return occ, pts
    with Path(ndjson_path).open(encoding="utf-8") as fh:
        for line in fh:
            f = json.loads(line)
            ak = _occ_key(f["properties"])
            occ[ak] += 1
            lon, lat = f["geometry"]["coordinates"]
            pts[ak].append((lon, lat))
    return occ, pts


def _key_multiplicities(occ):
    keys = collections.Counter()
    for ak, c in occ.items():
        d = dict(zip(RA_ATTRS, ak))
        if d["osm_id"] is not None:
            keys[(d["osm_type"], d["osm_id"])] += c
    return keys


GRID_EXTENT = 4096
BUFFER_COPY_TOLERANCE_UNITS = 2  # tile-grid units; a point is rounded separately in each tile that holds it


def _to_grid(lon, lat, z):
    """Position of a point on the integer grid of zoom z (longitude modulo the world width)."""
    world = (1 << z) * GRID_EXTENT
    lat = max(-85.0511287798, min(85.0511287798, lat))
    gx = ((lon + 180.0) / 360.0 * world) % world
    gy = (1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * world
    return gx, gy


def _observed_points(e, z, tol=BUFFER_COPY_TOLERANCE_UNITS):
    """Per attribute tuple, the positions held in a tile proper (core) and the buffer positions that may
    stand for a point no tile proper holds.

    A point is rounded separately in every tile that holds it, so its copies in neighbouring buffers differ
    by a grid unit or so. The buffer points of one attribute tuple are grouped into clusters of positions
    within tol of one another; a cluster stands for as many distinct points as the largest number of
    buffer points any single tile holds in it (so coincident or adjacent places remain several), and its
    candidates are the positions that tile holds."""
    world = (1 << z) * GRID_EXTENT
    core = collections.defaultdict(list)
    for (ak, pos), c in e["occ_core"].items():
        core[ak].extend([pos] * c)
    per_ak = collections.defaultdict(lambda: collections.defaultdict(list))
    for tile, by_ak in e["occ_buf"].items():
        for ak, positions in by_ak.items():
            per_ak[ak][tile].extend(positions)
    buffer = {}
    for ak, tiles in per_ak.items():
        allpos = sorted({pos for plist in tiles.values() for pos in plist})
        parent = {pos: pos for pos in allpos}

        def find(u):
            while parent[u] != u:
                parent[u] = parent[parent[u]]
                u = parent[u]
            return u

        index = collections.defaultdict(list)
        for pos in allpos:
            index[(pos[0] // 4, pos[1] // 4)].append(pos)
        cx_max = max(1, world // 4)
        for pos in allpos:
            cx, cy = pos[0] // 4, pos[1] // 4
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for v in index.get(((cx + dx) % cx_max, cy + dy), ()):
                        if v != pos and min(abs(pos[0] - v[0]), world - abs(pos[0] - v[0])) <= tol \
                                and abs(pos[1] - v[1]) <= tol:
                            ra, rb = find(pos), find(v)
                            if ra != rb:
                                parent[ra] = rb
        best = {}
        for tile, plist in tiles.items():
            groups = collections.defaultdict(list)
            for pos in plist:
                groups[find(pos)].append(pos)
            for root, members in groups.items():
                if root not in best or len(members) > len(best[root]):
                    best[root] = members
        buffer[ak] = [pos for members in best.values() for pos in members]
    return core, buffer


def _reconcile_zoom(e, expected_grid, expected_keys, expected_religion, expected, cc, z, final_zoom):
    """Compare one decoded RA zoom with the expected places. Returns (row, problems).

    expected_grid maps each attribute tuple to the grid positions of its places at this zoom. Within
    every attribute group, every expected place is paired one to one with a decoded point within
    BUFFER_COPY_TOLERANCE_UNITS grid units (longitude modulo the world width), using tile-proper points
    and, where they do not suffice, points that lie only in a tile buffer. The number of places a tile
    proper holds is the size of a maximum matching against the tile-proper points alone; a place that
    needs a buffer point to be paired is held only in a buffer; a place with no partner at all is missing;
    a tile-proper point that no matching can pair with an expected place is in excess. Keyed and keyless places are treated alike. Two places of
    one attribute group closer than the tolerance cannot be told apart, so a copy of one in a buffer can
    stand for the other. At the final zoom every place must lie in a tile proper, so counts, osm-key
    multiplicities and religion composition are exact there."""
    core, buffer = _observed_points(e, z)
    world = (1 << z) * GRID_EXTENT
    tol = BUFFER_COPY_TOLERANCE_UNITS
    keyless_idx = RA_ATTRS.index("osm_id")
    held = buffer_only = missing = excess = 0
    keyless_buffer_only = keyless_missing = 0
    for ak in set(expected_grid) | set(core):
        ex = expected_grid.get(ak, [])
        cr = core.get(ak, [])
        # a maximum matching against the tile-proper points alone fixes how many places a tile proper holds;
        # a maximum matching against proper and buffer points together fixes how many have any copy at all
        # (a matching of the proper points alone could leave the wrong place unmatched)
        n_core = sum(1 for m in _pair_points(ex, cr, tol, world) if m >= 0)
        bf = buffer.get(ak, [])
        n_all = sum(1 for m in _pair_points(ex, cr + bf, tol, world) if m >= 0) if bf else n_core
        held += n_core
        excess += len(cr) - n_core
        got, lost = n_all - n_core, len(ex) - n_all
        buffer_only += got
        missing += lost
        if ak[keyless_idx] is None:
            keyless_buffer_only += got
            keyless_missing += lost
    other = {k: v for k, v in e["cc"].items() if k is not None and str(k).upper() != cc.upper()}
    want_set = set(expected_keys)
    missing_keys = len(want_set - e["keys"])
    extra_keys = len(e["keys"] - want_set)
    excess_key_mult = sum(max(0, c - expected_keys.get(k, 0)) for k, c in e["core_keys"].items())
    short_key_mult = sum(max(0, c - e["core_keys"].get(k, 0)) for k, c in expected_keys.items())
    excess_rel = {str(k): v - expected_religion.get(str(k), 0) for k, v in e["religion"].items()
                  if v > expected_religion.get(str(k), 0)}
    short_rel = {k: expected_religion[k] - e["religion"].get(k, 0) for k in expected_religion
                 if e["religion"].get(k, 0) < expected_religion[k]}
    row = {
        "points_in_tile_proper": e["core"], "shortfall_in_tile_proper": expected - e["core"],
        "places_expected": expected,
        "places_paired_with_a_tile_proper_point": held,
        "places_held_only_in_tile_buffers": buffer_only,
        "keyless_places_held_only_in_tile_buffers": keyless_buffer_only,
        "places_missing": missing, "keyless_places_missing": keyless_missing,
        "tile_proper_points_without_an_expected_place": excess,
        "osm_keys_in_any_tile": len(e["keys"]), "osm_keys_missing_from_every_tile": missing_keys,
        "osm_keys_not_expected": extra_keys, "osm_key_occurrences_short_in_tile_proper": short_key_mult,
        "religion_short_in_tile_proper": short_rel,
        "foreign_country": {str(k): v for k, v in other.items()},
    }
    problems = []
    if e["core"] > expected:
        problems.append(f"z{z}: {e['core']} points in tile proper, more than {expected}")
    if missing or excess:
        problems.append(
            f"z{z}: places and decoded points differ (places missing from every tile {missing}, "
            f"of which keyless {keyless_missing}; tile-proper points without an expected place {excess})")
    if missing_keys or extra_keys:
        problems.append(f"z{z}: osm key sets differ (missing {missing_keys}, unexpected {extra_keys})")
    if excess_key_mult or excess_rel:
        problems.append(f"z{z}: more occurrences than expected (osm keys {excess_key_mult}, religion {excess_rel})")
    if other:
        problems.append(f"z{z}: foreign country codes {other}")
    if z == final_zoom:
        # the archive's maximum zoom: every point is held by the tile whose proper area contains it
        if e["core"] != expected:
            problems.append(f"z{z}: {e['core']} points in tile proper, expected {expected}")
        if buffer_only:
            problems.append(f"z{z}: {buffer_only} places held only in tile buffers")
        if short_key_mult:
            problems.append(f"z{z}: {short_key_mult} osm key occurrences short in tile proper")
        if short_rel:
            problems.append(f"z{z}: religion composition short {short_rel}")
    return row, problems


def _validate_ra(args):
    path, cc, expected, ndjson_path, expected_religion = args
    expected_occ, expected_pts = _expected_occurrences(ndjson_path)
    expected_keys = _key_multiplicities(expected_occ)
    r = _archive_scan(path, set(RA_ZOOMS), want_keys=True)
    out = {"file": Path(path).name, "country": cc, "expected": expected, "sizes": r["sizes"],
           "attributes": r["attributes"], "layers": r["layers"], "zooms": {}, "problems": []}
    if sum(expected_occ.values()) != expected:
        out["problems"].append(f"expected NDJSON holds {sum(expected_occ.values())} points, not {expected}")
    for z in RA_ZOOMS:
        sz = r["sizes"].get(z)
        if not sz or sz["tiles"] < 1:
            out["problems"].append(f"z{z}: no tiles")
        e = r["decoded"][z]
        grid = {ak: [_to_grid(lon, lat, z) for lon, lat in pts] for ak, pts in expected_pts.items()}
        row, probs = _reconcile_zoom(e, grid, expected_keys, expected_religion, expected, cc, z, RA_ZOOMS[-1])
        out["zooms"][str(z)] = row
        out["problems"].extend(probs)
    out["shortfall_in_tile_proper_by_zoom"] = {str(z): out["zooms"][str(z)]["shortfall_in_tile_proper"]
                                               for z in RA_ZOOMS}
    if r["layers"] != [OVERVIEW_LAYER]:
        out["problems"].append(f"layers {r['layers']}")
    if not set(r["attributes"]) <= set(RA_ATTRS) or "religion" not in r["attributes"]:
        out["problems"].append(f"attributes {r['attributes']}")
    if (r["header_min_zoom"], r["header_max_zoom"]) != (RA_ZOOMS[0], RA_ZOOMS[-1]):
        out["problems"].append(f"zoom range {r['header_min_zoom']}-{r['header_max_zoom']}")
    return out


OVERVIEW_ZOOMS = tuple(range(0, 6))


def _check_overview(ov, in_share, total_in):
    """Overview share table and its problems. Every expected zoom needs tiles and features, and every
    compared share has to be finite: an empty zoom has no shares, which is a failure, not a pass.
    Returns (shares, problems, criteria_not_met)."""
    shares, problems, unmet = {}, [], []
    if (ov["header_min_zoom"], ov["header_max_zoom"]) != (OVERVIEW_ZOOMS[0], OVERVIEW_ZOOMS[-1]):
        problems.append(f"overview header zooms {ov['header_min_zoom']}-{ov['header_max_zoom']}, "
                        f"expected {OVERVIEW_ZOOMS[0]}-{OVERVIEW_ZOOMS[-1]}")
    for z in OVERVIEW_ZOOMS:
        e = ov["decoded"][z] if z in ov["decoded"] else {"core": 0, "religion": collections.Counter()}
        kept = e["core"]
        tiles = ov["sizes"].get(z, {}).get("tiles", 0)
        if tiles < 1:
            problems.append(f"overview z{z}: no tiles")
        if kept < 1:
            problems.append(f"overview z{z}: no features")
        row = {"kept_features": kept, "fraction_kept": kept / total_in, "religions": {}}
        w = 0.0
        finite = kept >= 1
        for rel, s in in_share.items():
            if s <= SHARE_FLOOR:
                continue
            ks = e["religion"].get(rel, 0) / kept if kept else float("nan")
            d = (ks - s) * 100
            if not math.isfinite(d):
                finite = False
                row["religions"][rel] = {"input_pct": round(s * 100, 3), "kept_pct": None, "diff_pp": None}
                continue
            row["religions"][rel] = {"input_pct": round(s * 100, 3), "kept_pct": round(ks * 100, 3),
                                     "diff_pp": round(d, 3)}
            w = max(w, abs(d))
        if not finite:
            problems.append(f"overview z{z}: religion shares are not finite")
        row["max_abs_diff_pp"] = round(w, 3) if finite else None
        row["within_tolerance"] = bool(finite and w <= SHARE_TOLERANCE_PP)
        shares[str(z)] = row
        if finite and w > SHARE_TOLERANCE_PP:
            unmet.append(f"overview z{z}: religion share deviates by {w:.3f} pp from the input "
                         f"(tolerance {SHARE_TOLERANCE_PP} pp)")
    return shares, problems, unmet


def cmd_validate(a):
    work = Path(a.work)
    out = work / "out"
    stats = json.loads((work / "input-stats.json").read_text())
    report = {"generated_at": datetime.now(timezone.utc).isoformat(), "problems": [], "criteria_not_met": []}
    problems = report["problems"]

    # per-country archives
    tasks = [(str(out / f"ra-dots-{cc.lower()}-{SNAPSHOT}.pmtiles"), cc, n,
              str(work / "country-ndjson" / f"{cc.lower()}.ndjson"), stats["religion_by_country"][cc])
             for cc, n in sorted(stats["by_country"].items(), key=lambda kv: -kv[1])]
    missing = [t[0] for t in tasks if not Path(t[0]).exists()]
    if missing:
        problems.append(f"missing archives: {missing}")
    tasks = [t for t in tasks if Path(t[0]).exists()]
    ra = []
    with mp.Pool(a.jobs) as pool:
        for i, res in enumerate(pool.imap_unordered(_validate_ra, tasks), 1):
            ra.append(res)
            if res["problems"]:
                problems.extend(f"{res['file']}: {p}" for p in res["problems"])
            if i % 20 == 0:
                print(f"  ra-dots validated {i}/{len(tasks)}", flush=True)
    ra.sort(key=lambda r: -r["expected"])
    report["ra_dots"] = ra
    report["ra_dots_summary"] = {
        "archives": len(ra),
        "points_expected": sum(r["expected"] for r in ra),
        "points_found_z7": sum(r["zooms"]["7"]["points_in_tile_proper"] for r in ra),
        "points_found_by_zoom": {str(z): sum(r["zooms"][str(z)]["points_in_tile_proper"] for r in ra) for z in RA_ZOOMS},
        "shortfall_in_tile_proper_by_zoom": {str(z): sum(r["shortfall_in_tile_proper_by_zoom"][str(z)] for r in ra)
                                             for z in RA_ZOOMS},
        "places_missing_by_zoom": {str(z): sum(r["zooms"][str(z)]["places_missing"] for r in ra) for z in RA_ZOOMS},
        "tile_proper_points_without_an_expected_place_by_zoom": {
            str(z): sum(r["zooms"][str(z)]["tile_proper_points_without_an_expected_place"] for r in ra)
            for z in RA_ZOOMS},
        "places_held_only_in_tile_buffers_by_zoom": {
            str(z): sum(r["zooms"][str(z)]["places_held_only_in_tile_buffers"] for r in ra) for z in RA_ZOOMS},
        "keyless_places_held_only_in_tile_buffers_by_zoom": {
            str(z): sum(r["zooms"][str(z)]["keyless_places_held_only_in_tile_buffers"] for r in ra)
            for z in RA_ZOOMS},
        "archives_with_matching_counts": sum(1 for r in ra if not r["problems"]),
        "points_without_valid_country_code": stats["no_valid_country_code_count"],
        "points_in_no_ra_archive": stats["excluded_from_every_ra_archive"],
        "no_valid_country_code_values": stats["no_valid_country_code_values"],
        "no_valid_country_code_but_country_attribute": stats["no_valid_country_code_but_country_attribute"],
        "country_routing": stats["country_routing"],
    }

    # overview
    ov_path = out / f"places-overview-v2-{SNAPSHOT}.pmtiles"
    with mp.Pool(a.jobs) as pool:
        ov = _archive_scan(str(ov_path), set(range(0, 6)), pool=pool)
    total_in = stats["total"]
    in_share = {k: v / total_in for k, v in stats["by_religion"].items()}
    shares, ov_problems, unmet = _check_overview(ov, in_share, total_in)
    problems.extend(ov_problems)
    report["criteria_not_met"].extend(unmet)
    report["overview"] = {
        "file": ov_path.name, "bytes": ov_path.stat().st_size, "sizes": ov["sizes"],
        "attributes": ov["attributes"], "layers": ov["layers"], "shares": shares,
        "metadata_vector_layers": ov["metadata"].get("vector_layers"),
        "header_zoom": [ov["header_min_zoom"], ov["header_max_zoom"]],
    }
    if not ov["sizes"]:
        problems.append("overview holds no tiles")
    if ov["layers"] != [OVERVIEW_LAYER]:
        problems.append(f"overview layers {ov['layers']}")
    allowed = set(OVERVIEW_ATTRS)
    if not set(ov["attributes"]) <= allowed or not {"religion", "osm_id", "osm_type", "country_code"} <= set(ov["attributes"]):
        problems.append(f"overview attributes {ov['attributes']}")
    z0 = ov["sizes"].get(0, {}).get("max_bytes")
    report["overview"]["z0_tile_bytes"] = z0
    if z0 is None or z0 >= Z0_LIMIT_BYTES:
        problems.append(f"overview z0 tile {z0} bytes (limit {Z0_LIMIT_BYTES})")
    fh, src, rd, h, _all, Compression = _open_pm(str(ov_path))
    z0data = rd.get(0, 0, 0)
    try:
        d = gzip.decompress(z0data) if h["tile_compression"] == Compression.GZIP else z0data
        report["overview"]["z0_decodes_cleanly"] = len(d) > 0
    except Exception as exc:  # noqa: BLE001
        report["overview"]["z0_decodes_cleanly"] = False
        problems.append(f"z0 decode failed: {exc}")
    fh.close()

    # comparison with the live tiles (read-only rollback copy)
    if a.live_overview:
        report["live_comparison"] = _compare_live(str(ov_path), a.live_overview)

    # max tile bytes for ra-dots by zoom
    mx = collections.defaultdict(int)
    for r in ra:
        for z, s in r["sizes"].items():
            mx[z] = max(mx[z], s["max_bytes"])
    report["ra_dots_max_tile_bytes_by_zoom"] = dict(mx)
    big = {}
    for z in RA_ZOOMS:
        over = sorted(((r["country"], r["sizes"][z]["max_bytes"]) for r in ra
                       if r["sizes"].get(z, {}).get("max_bytes", 0) > 1_000_000),
                      key=lambda t: -t[1])
        if over:
            big[z] = over
    report["ra_dots_tiles_over_1mb"] = {str(z): [{"country": c, "max_bytes": n} for c, n in v] for z, v in big.items()}
    report["warnings"] = [
        f"ra-dots z{z}: {len(v)} archives have a tile over 1 MB ({', '.join(c for c, _ in v)}); largest {v[0][1]:,} bytes. "
        "The client must not request these zooms without a minimum zoom (plan item R2); phone performance is unmeasured."
        for z, v in big.items()]
    report["status"] = ("failed" if problems or report["criteria_not_met"]
                        else "passed_with_warnings" if report["warnings"] else "passed")
    (work / "validation-report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    print(f"validate: status {report['status']}; {len(problems)} problems; "
          f"{len(report['criteria_not_met'])} criteria not met", flush=True)
    for p in problems[:50]:
        print("  -", p)
    for c in report["criteria_not_met"]:
        print("  - criterion not met:", c)
    if problems:
        sys.exit(5)
    if report["criteria_not_met"]:
        sys.exit(6)


def _compare_live(new_path, live_path, seed=20260722):
    fh1, s1, r1, h1, _, _ = _open_pm(new_path)
    fh2, s2, r2, h2, all2, _ = _open_pm(live_path)
    rng = random.Random(seed)
    live_tiles = collections.defaultdict(list)
    for (z, x, y), data in all2(s2):
        live_tiles[z].append((x, y, len(data)))
    out = {"live_file": Path(live_path).name, "live_bytes": Path(live_path).stat().st_size,
           "new_bytes": Path(new_path).stat().st_size, "seed": seed, "zooms": {}}
    sample_n = {0: 1, 1: 4, 2: 16, 3: 64, 4: 60, 5: 60}
    for z in range(0, 6):
        tiles = live_tiles[z]
        pick = tiles if len(tiles) <= sample_n[z] else rng.sample(tiles, sample_n[z])
        live_sum = new_sum = n_new = 0
        for x, y, ln in pick:
            nb = r1.get(z, x, y)
            live_sum += ln
            if nb:
                new_sum += len(nb)
                n_new += 1
        out["zooms"][str(z)] = {
            "sampled": len(pick), "present_in_new": n_new, "live_bytes": live_sum, "new_bytes": new_sum,
            "reduction": round(1 - new_sum / live_sum, 4) if live_sum else None,
            "live_max_tile_bytes": max(t[2] for t in tiles) if tiles else None,
        }
    fh1.close()
    fh2.close()
    return out


# --------------------------------------------------------------- manifest

def _sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for blk in iter(lambda: fh.read(1 << 22), b""):
            h.update(blk)
    return h.hexdigest()


def _cmd_text(c):
    return "; ".join(c) if isinstance(c, list) else c


def _cache_uri(path):
    """A build output's location for the public record: its file name in the build cache.
    Never the host name or the absolute path of the machine that built it."""
    return f"build-cache:{Path(str(path)).name}"


def _uri_name(uri):
    """The file name a durable_files uri points at, for build-cache:, r2:// and older forms alike,
    so the manifest identity does not depend on how a location is written."""
    return uri.rsplit("/", 1)[-1].rsplit(":", 1)[-1]


# an absolute local path not inside a URL: the home, temporary and volume roots, ~/ and drive letters
_LOCAL_PATH = re.compile(r"(?:(?<![\w.\-/>])/(?:Users|home|private|var|tmp|Volumes|mnt|root|opt|srv)/|(?<![\w.])~/|(?<![\w])[A-Za-z]:\\)"
                         r"[^\s\"'<>;,()]*")


def _root_forms(roots):
    """Each root's absolute forms (as given and with symlinks resolved), longest first, so the most
    specific root wins. Relative forms are never matched in text: "tools/tiles-r2" or "work" would
    also match public references and ordinary words; relative command arguments are handled by
    _public_args, which compares them in absolute form."""
    forms = set()
    for root, placeholder in roots:
        if not root:
            continue
        absolute = os.path.abspath(str(Path(str(root)).expanduser()))
        for form in (absolute, str(Path(absolute).resolve())):
            form = form.rstrip("/")
            if form:
                forms.add((form, placeholder))
    return sorted(forms, key=lambda f: -len(f[0]))


def _public_args(args, roots=()):
    """A command's arguments with local paths redacted one argument at a time, before they are joined
    into text, so a path containing spaces is replaced whole. Relative arguments are compared in their
    absolute form, so a relative --work is redacted too."""
    absolute_roots = [(f, p) for f, p in _root_forms(roots) if f.startswith("/")]
    out = []
    for arg in map(str, args):
        candidate = os.path.abspath(os.path.expanduser(arg)) if ("/" in arg or arg.startswith("~")) else None
        for form, placeholder in absolute_roots:
            if candidate and (candidate == form or candidate.startswith(form + "/")):
                arg = placeholder + candidate[len(form):]
                break
        else:
            if _LOCAL_PATH.match(arg):
                arg = "<local>/" + re.split(r"[/\\]", arg.rstrip("/\\"))[-1]
        out.append(arg)
    return out


def _public_paths(value, roots=()):
    """Return value (a string, or lists and dicts of them) with each local root replaced by its placeholder
    and any other absolute local path reduced to <local>/<file name>, so public records never carry a
    machine's directory layout. Roots match as whole path components only; a path with spaces in recorded
    text cannot be delimited reliably, so commands are redacted with _public_args before they are joined."""
    patterns = [(re.compile(r"(?<![\w.-])" + re.escape(form) + r"(?=/|$|[\s\"'<>;,()\]])"), placeholder)
                for form, placeholder in _root_forms(roots)]

    def clean(s):
        for pattern, placeholder in patterns:
            s = pattern.sub(lambda m: placeholder, s)
        return _LOCAL_PATH.sub(lambda m: "<local>/" + re.split(r"[/\\]", m.group(0).rstrip("/\\"))[-1], s)

    def walk(v):
        if isinstance(v, str):
            return clean(v)
        if isinstance(v, list):
            return [walk(x) for x in v]
        if isinstance(v, dict):
            return {(clean(k) if isinstance(k, str) else k): walk(x) for k, x in v.items()}
        return v

    return walk(value)


# mbtiles metadata that may enter a public record: structural fields only. name, description,
# attribution and generator_options are free text (generator_options is the command line, which can
# carry local paths), so they are dropped with every field not listed here
_PUBLIC_META_FIELDS = ("format", "type", "version", "scheme", "minzoom", "maxzoom", "bounds",
                       "antimeridian_adjusted_bounds", "center")
_PUBLIC_VECTOR_LAYER_FIELDS = ("id", "minzoom", "maxzoom", "fields")
_PUBLIC_TILESTATS_LAYER_FIELDS = ("layer", "count", "geometry", "attributeCount")
_PUBLIC_ATTRIBUTE_FIELDS = ("attribute", "count", "type", "min", "max")
_GENERATOR = re.compile(r"^[A-Za-z][\w.-]* v?\d[\w.-]*$")
# layer, field and attribute names that may reach the public record: a short identifier, never a path
_PUBLIC_NAME = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_:.-]{0,63}$")
_PUBLIC_FIELD_TYPES = {"String", "Number", "Boolean", "Mixed"}
_PUBLIC_ATTRIBUTE_TYPES = {"string", "number", "boolean", "mixed"}
_PUBLIC_GEOMETRIES = {"Point", "LineString", "Polygon"}


def _public_name(v):
    return isinstance(v, str) and bool(_PUBLIC_NAME.match(v))


def _public_vector_layer(layer):
    kept = _pick(layer, _PUBLIC_VECTOR_LAYER_FIELDS)
    if "id" in kept and not _public_name(kept["id"]):
        del kept["id"]
    if "fields" in kept:
        fields = kept["fields"] if isinstance(kept["fields"], dict) else {}
        kept["fields"] = {k: v for k, v in fields.items() if _public_name(k) and v in _PUBLIC_FIELD_TYPES}
    return kept


def _public_attribute(attr):
    kept = {k: v for k, v in _pick(attr, _PUBLIC_ATTRIBUTE_FIELDS).items()
            if k not in ("min", "max") or (isinstance(v, (int, float)) and not isinstance(v, bool))}
    if not _public_name(kept.get("attribute")):
        return None
    if "type" in kept and kept["type"] not in _PUBLIC_ATTRIBUTE_TYPES:
        del kept["type"]
    return kept


def _pick(d, keys):
    return {k: d[k] for k in keys if isinstance(d, dict) and k in d}


def _public_metadata(meta):
    """The source's mbtiles metadata reduced to an allowlist of structural fields.

    tippecanoe writes up to 100 sample values per attribute into the tilestats (phone numbers,
    raw tags, addresses, websites), and other fields hold free text. The public record keeps the
    layer definitions (field types), the aggregate tilestats (counts, attribute names and types,
    numeric ranges), the bounds and zooms, the generator's name and version, and tippecanoe's
    numeric decisions; it drops every attribute value and every field not listed."""
    out = {k: meta[k] for k in _PUBLIC_META_FIELDS if k in meta}
    if isinstance(meta.get("generator"), str) and _GENERATOR.match(meta["generator"]):
        out["generator"] = meta["generator"]
    try:
        decisions = json.loads(meta.get("tippecanoe_decisions") or "null")
    except ValueError:
        decisions = None
    if isinstance(decisions, dict):
        numeric = {k: v for k, v in decisions.items() if isinstance(v, (int, float)) and not isinstance(v, bool)}
        out["tippecanoe_decisions"] = json.dumps(numeric, separators=(",", ":"))
    raw = meta.get("json")
    try:
        doc = json.loads(raw) if isinstance(raw, str) else None
    except ValueError:
        doc = None
    if isinstance(doc, dict):
        public = {}
        if isinstance(doc.get("vector_layers"), list):
            public["vector_layers"] = [_public_vector_layer(layer) for layer in doc["vector_layers"]]
        ts = doc.get("tilestats")
        if isinstance(ts, dict):
            layers = []
            for layer in ts.get("layers") or []:
                kept = _pick(layer, _PUBLIC_TILESTATS_LAYER_FIELDS)
                if "layer" in kept and not _public_name(kept["layer"]):
                    del kept["layer"]
                if "geometry" in kept and kept["geometry"] not in _PUBLIC_GEOMETRIES:
                    del kept["geometry"]
                if isinstance(layer, dict) and isinstance(layer.get("attributes"), list):
                    kept["attributes"] = [a for a in map(_public_attribute, layer["attributes"]) if a is not None]
                layers.append(kept)
            public["tilestats"] = {**_pick(ts, ("layerCount",)), "layers": layers}
        out["json"] = json.dumps(public, ensure_ascii=False, separators=(",", ":"))
    return out


def _output_commands(name):
    """The commands that built one output, regenerated from the build's flags with placeholder paths.

    The manifest does not copy commands from build-info.json: an older build-info.json holds them
    flattened to text, in which a relative path cannot be told apart and redacted. The regenerated
    text is the form current builds record."""
    tmp, parts, out = "<work>/tmp", "<work>/overview-parts", "<work>/out"
    if name.startswith("places-overview"):
        cmds = [["tippecanoe", "-Z2", "-z5", *OVERVIEW_PART_FLAGS, "--force", "--temporary-directory", tmp,
                 "-o", f"{parts}/z2-5.pmtiles", "<work>/slim.ndjson"]]
        for zoom in (0, 1):
            cmds.append(["tippecanoe", *overview_uniform_flags(zoom), "--force", "--temporary-directory", tmp,
                         "-o", f"{parts}/z{zoom}.pmtiles", f"{parts}/z{zoom}-sample.ndjson"])
        cmds.append(["tile-join", "-pk", "-f", "-o", f"{out}/{name}",
                     f"{parts}/z0.pmtiles", f"{parts}/z1.pmtiles", f"{parts}/z2-5.pmtiles"])
        return "; ".join(" ".join(c) for c in cmds)
    m = re.fullmatch(rf"ra-dots-([A-Za-z]{{2}})-{SNAPSHOT}\.pmtiles", name)
    if not m:
        raise ValueError(f"no command recorded for {name}")
    cc = m.group(1)
    return " ".join(["tippecanoe", *RA_FLAGS, "--force", "--temporary-directory", f"{tmp}/{cc}",
                     "-o", f"{out}/{name}", f"<work>/country-ndjson/{cc}.ndjson"])


def _public_extract(ex):
    """The extract report for public records: hashes, sizes, metadata without value samples, and counts.
    The feature-level detail (names and osm keys of the far-edge points) stays in the private work directory."""
    out = json.loads(json.dumps(ex))
    if isinstance(out.get("source"), dict) and "metadata" in out["source"]:
        out["source"]["metadata"] = _public_metadata(out["source"]["metadata"])
    elif "edge_points_added_detail" not in out:
        return out  # the first build's record carries neither metadata nor feature detail
    detail = out.pop("edge_points_added_detail", None)
    out["edge_points_added_detail_omitted"] = len(detail) if detail is not None else 0
    au = out.get("audit")
    if au:
        for k in ("examples_only_at_extraction_zoom", "examples_only_at_audit_zoom"):
            if au.pop(k, None) is not None:
                au[k + "_omitted"] = True
        au.get("audit_zoom_report", {}).pop("edge_points_added_detail", None)
    return out


_CITATION_META = re.compile(r"(mbtiles metadata: ).*?(; tippecanoe tilestats count)", re.S)


def cmd_scrub_manifests(a):
    """Rewrite the tracked records in --manifest-dir without attribute-value samples. Archive hashes,
    sizes, layer definitions and aggregate counts are untouched. Idempotent."""
    mdir = Path(a.manifest_dir)
    for stats_path in sorted(mdir.glob("input-stats-*.json")):
        d = json.loads(stats_path.read_text())
        if "extract" not in d:
            continue
        d["extract"] = _public_extract(d["extract"])
        stats_path.write_text(json.dumps(d, indent=2, ensure_ascii=False) + "\n")
        tag = stats_path.stem[len("input-stats-tiles-v2-"):]
        mpath = mdir / f"tiles-v2-{tag}.manifest.json"
        if mpath.exists():
            m = json.loads(mpath.read_text())
            if not isinstance(d["extract"].get("source"), dict) or "metadata" not in d["extract"]["source"]:
                continue
            meta = json.dumps(d["extract"]["source"]["metadata"], ensure_ascii=False)
            m["source"]["citation"] = _CITATION_META.sub(lambda mt: mt.group(1) + meta + mt.group(2),
                                                         m["source"]["citation"])
            mpath.write_text(json.dumps(m, indent=2, ensure_ascii=False) + "\n")
        print(f"scrub: {stats_path.name}")


def cmd_manifest(a):
    import jsonschema

    work, out = Path(a.work), Path(a.work) / "out"
    stats = json.loads((work / "input-stats.json").read_text())
    ex = json.loads((work / "extract-report.json").read_text())
    info = json.loads((work / "build-info.json").read_text())
    rep = json.loads((work / "validation-report.json").read_text())
    if rep["status"] == "failed":
        print("manifest: the validation report says failed; no manifest is written", file=sys.stderr)
        sys.exit(6)
    ra_counts = {r["file"]: r["expected"] for r in rep["ra_dots"]}
    files = []
    for p in sorted(out.glob("*.pmtiles")):
        if p.name not in info["commands"]:
            print(f"manifest: build-info.json records no build of {p.name}", file=sys.stderr)
            sys.exit(6)
        is_ov = p.name.startswith("places-overview")
        feats = None if is_ov else ra_counts.get(p.name)
        note = (f"public overview tier, z0-5, layer {OVERVIEW_LAYER}, fraction-preserving sample "
                f"(z2-5 tippecanoe {' '.join(OVERVIEW_PART_FLAGS)}; z0 and z1 religion-stratified uniform samples); "
                f"commands: {_output_commands(p.name)}"
                if is_ov else
                f"RA dots for one country, z3-7, every point kept; command: {_output_commands(p.name)}")
        files.append({
            "uri": _cache_uri(p), "storage_provider": "other",
            "format": "pmtiles", "bytes": p.stat().st_size, "sha256": _sha256(p),
            "feature_count": feats if feats is not None else stats["total"] if is_ov else None,
            "privacy": "public", "licence_status": "needs_review",
            "notes": note + (" feature_count is the input count; the tiles hold a sample." if is_ov else "")
                     + " Location is a machine-local build output on the build machine, a cache and not a durable store;"
                     " the durable copy is the R2 object, once uploaded and recorded.",
        })
    params = {
        "extract_zoom": ex["zoom"], "audit_zoom": a.audit_zoom, "country_routing": stats["country_routing"],
        "overview_flags": OVERVIEW_FLAGS, "overview_part_flags": OVERVIEW_PART_FLAGS,
        "overview_uniform_flags": "tippecanoe -Z<z> -z<z> -r1 --no-feature-limit --no-tile-size-limit, z in (0, 1)", "overview_uniform_seed": Z1_SEED,
        "overview_uniform_calibration": info.get("overview_uniform_calibration"), "ra_dots_flags": RA_FLAGS,
        "overview_attributes": [k for k in OVERVIEW_ATTRS if k != "name:en" or stats["name_en_features"]],
        "ra_dots_attributes": RA_ATTRS, "name_en": stats["name_en_note"],
        "source_sha256": ex["source"]["sha256"], "source_bytes": ex["source"]["bytes"],
    }
    # identity: the output digests and the build parameters, so a different overview, a different routing
    # mode or different flags cannot share a version
    ident = hashlib.sha256(json.dumps(
        {"files": sorted((_uri_name(f["uri"]), f["sha256"]) for f in files),
         "params": {k: v for k, v in params.items() if k != "overview_uniform_calibration"}},
        sort_keys=True).encode()).hexdigest()
    version_id = f"tiles-v2-{SNAPSHOT}:{ident[:16]}"
    manifest_id = f"manifest:tiles-v2-{SNAPSHOT}-{ident[:12]}"
    au = ex.get("audit", {})
    manifest = {
        "$schema": "../../../schemas/data-manifest.schema.json",
        "schema_version": "data-manifest.v2",
        "manifest_id": manifest_id,
        "dataset_id": f"tiles-v2-{SNAPSHOT}",
        "dataset_version_id": version_id,
        **({"supersedes_manifest_id": a.supersedes} if a.supersedes else {}),
        "dataset_family": "places-tiles",
        "dataset_role": "public_product",
        "scope": {"level": "global", "snapshot_date": "2026-07-22", "pipeline_stage": "staged"},
        "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "created_by": a.created_by,
        "pipeline": {
            "script": "tools/tiles-r2/build_tiles_v2.py",
            "git_commit": a.git_commit or None,
            "command": "uv run tools/tiles-r2/build_tiles_v2.py all --work <dir> --source <places.mbtiles>",
            "parameters": params,
            "software_versions": {"tippecanoe": info["tippecanoe"], "python": sys.version.split()[0]},
        },
        "source": {
            "provider": "places.mbtiles, the live places tileset built 2026-07-22 (all_places.ndjson, no longer retained)",
            "licence": None,
            "local_cache_hint": _cache_uri(ex["source"]["path"]),
            "citation": (f"sha256 {ex['source']['sha256']}, {ex['source']['bytes']} bytes; "
                         f"mbtiles metadata (attribute-value samples omitted): "
                         f"{json.dumps(_public_metadata(ex['source']['metadata']), ensure_ascii=False)}; "
                         f"tippecanoe tilestats count {EXPECTED_COUNT} features, layer places; "
                         f"decoded at z{ex['zoom']}: {ex['features_in_tile_proper']} features in tile proper plus "
                         f"{ex['edge_points_added']} far-edge points no tile held = {ex['unique']}; "
                         f"{ex['features_without_osm_key']} features carry no osm_id, osm_type or id; "
                         f"{ex['osm_keys_occurring_more_than_once']} osm keys occur twice at identical coordinates in the source. "
                         f"Original dataset links and retrieval date are not recorded in the source archive."),
            "licence_todo": "licence and attribution of the 701,349 places without an OSM key are not established; "
                            "publication gate (serving the archives) stays open until documented",
        },
        "durable_files": files,
        "validation": {
            "status": rep["status"],
            "commands": ["uv run tools/tiles-r2/build_tiles_v2.py validate --work <dir> --live-overview <places-overview.pmtiles>"],
            "warnings": rep.get("warnings", []) + [
                "licence_status needs_review: licence of the places without an OSM key is not established",
                f"{stats['no_valid_country_code_count']} places carry no country_code (country routing: "
                f"{stats['country_routing']}); in fallback routing they are in the archive of their `country` attribute "
                "but still carry no osm_id, osm_type or country_code, so they cannot be revised by OSM key"],
            "notes": f"full report in tools/tiles-r2/manifests/validation-report-tiles-v2-{SNAPSHOT}-{ident[:12]}.md",
            "input_features": stats["total"],
            "ra_dots_points": rep["ra_dots_summary"]["points_expected"],
            "extraction_audit": au,
            "criteria_not_met": rep.get("criteria_not_met", []),
        },
        "downstream_status": "staged",
    }
    roots = [(work, "<work>"), (Path(str(ex["source"]["path"])).parent, "<source-dir>")]
    # redact only the fields that can carry local paths (file notes with their commands, the validation
    # block and report); identifiers, the pipeline block and the source citation are left as written
    manifest["durable_files"] = _public_paths(manifest["durable_files"], roots)
    manifest["validation"] = _public_paths(manifest["validation"], roots)
    rep = _public_paths(rep, roots)
    schema_path = Path(a.schema) if a.schema else Path(__file__).resolve().parents[2] / "schemas/data-manifest.schema.json"
    schema = json.loads(schema_path.read_text())
    jsonschema.validate(manifest, schema)
    dest = Path(a.manifest_dir)
    dest.mkdir(parents=True, exist_ok=True)
    tag = f"{SNAPSHOT}-{ident[:12]}"
    (dest / f"tiles-v2-{tag}.manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    (dest / f"validation-report-tiles-v2-{tag}.json").write_text(json.dumps(rep, indent=2, ensure_ascii=False) + "\n")
    (dest / f"input-stats-tiles-v2-{tag}.json").write_text(
        json.dumps(_public_paths({**stats, "extract": _public_extract(ex)}, roots), indent=2, ensure_ascii=False) + "\n")
    print(f"manifest: wrote {dest} (version {version_id})", flush=True)


def cmd_record_uploads(a):
    """Add the verified R2 objects to a manifest: --uploads is a JSON list of {key, bytes, sha256, ...}."""
    import jsonschema

    path = Path(a.manifest)
    manifest = json.loads(path.read_text())
    uploads = json.loads(Path(a.uploads).read_text())
    by_name = {_uri_name(f["uri"]): f for f in manifest["durable_files"] if not f["uri"].startswith("r2://")}
    added = []
    for u in uploads:
        src = by_name[u["key"]]
        if u["bytes"] != src["bytes"] or u["sha256"] != src["sha256"]:
            raise SystemExit(f"upload record for {u['key']} does not match the built file")
        added.append({
            "uri": f"r2://pow-tiles/{u['key']}", "storage_provider": "other", "format": "pmtiles",
            "bytes": u["bytes"], "sha256": u["sha256"], "feature_count": src.get("feature_count"),
            "privacy": "public", "licence_status": "needs_review",
            "notes": f"object in the Cloudflare R2 bucket pow-tiles under its file name; put on {u['uploaded_at']}; "
                     f"{u['verification']}. Not served: the Worker does not route versioned names until it is deployed.",
        })
    manifest["durable_files"] = [f for f in manifest["durable_files"] if not f["uri"].startswith("r2://")] + added
    schema_path = Path(a.schema) if a.schema else Path(__file__).resolve().parents[2] / "schemas/data-manifest.schema.json"
    jsonschema.validate(manifest, json.loads(schema_path.read_text()))
    path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    print(f"record-uploads: {len(added)} objects recorded in {path}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("stage", choices=["extract", "build", "validate", "manifest", "all", "record_uploads", "scrub_manifests"])
    ap.add_argument("--work", help="build directory (created if absent)")
    ap.add_argument("--manifest", help="record_uploads: manifest to update")
    ap.add_argument("--uploads", help="record_uploads: JSON list of verified uploads")
    ap.add_argument("--source", help="places.mbtiles (opened read-only)")
    ap.add_argument("--source-layer", default="places")
    ap.add_argument("--zoom", type=int, default=10)
    ap.add_argument("--jobs", type=int, default=max(1, (os.cpu_count() or 4) - 2))
    ap.add_argument("--live-overview", help="live places-overview.pmtiles for the size comparison")
    ap.add_argument("--manifest-dir", default=str(Path(__file__).resolve().parent / "manifests"))
    ap.add_argument("--country-routing", choices=["fallback", "strict"], default="fallback",
                    help="fallback (default): a place without a valid country_code is routed by its `country` "
                         "attribute, so every place is in a per-country archive (2026-09-04 ruling); "
                         "strict: country_code only, which leaves 701,349 places out")
    ap.add_argument("--audit-zoom", type=int, default=6,
                    help="independent source zoom for the feature-multiset audit (-1 skips it)")
    ap.add_argument("--supersedes", help="manifest_id of the manifest this build supersedes")
    ap.add_argument("--schema", help="path to schemas/data-manifest.schema.json (default: this repository's)")
    ap.add_argument("--git-commit")
    ap.add_argument("--created-by", default="claude-sonnet-5-5 (workflow agent)")
    a = ap.parse_args()
    stages = ["extract", "build", "validate", "manifest"] if a.stage == "all" else [a.stage]
    for s in stages:
        if s not in ("record_uploads", "scrub_manifests") and not a.work:
            ap.error("--work is required")
        if s == "extract" and not a.source:
            ap.error("extract needs --source")
        globals()[f"cmd_{s}"](a)


if __name__ == "__main__":
    main()
