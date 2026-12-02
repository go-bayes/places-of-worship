"""Refuse to write a published data product whose text carries internal process wording.

Python twin of scripts/lib/public_text_guard.R: the patterns live in scripts/public-text-markers.json,
which the CI check (scripts/check_public_text.mjs) also reads. Builders call assert_public_text() on
each object before writing it, so a rebuild cannot restore wording the published files no longer
carry. Every dictionary key and every string value is read, at any depth; runs of white space, line
breaks included, are read as one space.

Use from another checkout by path:

    import importlib.util
    spec = importlib.util.spec_from_file_location("public_text_guard", PUBLIC_ROOT / "scripts/lib/public_text_guard.py")
    guard = importlib.util.module_from_spec(spec); spec.loader.exec_module(guard)
    guard.assert_public_text(obj, "apps/regions/xx/data/area_summary_xx.json", PUBLIC_ROOT / "scripts/public-text-markers.json")
"""

from __future__ import annotations

import json
import re
from pathlib import Path

DEFAULT_MARKERS = Path(__file__).resolve().parents[1] / "public-text-markers.json"
_SPACE = re.compile(r"\s+")


def load_markers(path: str | Path = DEFAULT_MARKERS) -> list[tuple[str, re.Pattern[str]]]:
    cfg = json.loads(Path(path).read_text(encoding="utf-8"))
    return [
        (m["name"], re.compile(m["pattern"], re.IGNORECASE if "i" in m.get("flags", "") else 0))
        for m in cfg["markers"]
    ]


def public_text_strings(obj) -> set[str]:
    out: set[str] = set()
    stack = [obj]
    while stack:
        v = stack.pop()
        if isinstance(v, dict):
            for k, el in v.items():
                if isinstance(k, str):
                    out.add(k)
                stack.append(el)
        elif isinstance(v, (list, tuple)):
            stack.extend(v)
        elif isinstance(v, str):
            out.add(v)
    return {_SPACE.sub(" ", s) for s in out if s}


def assert_public_text(obj, label: str = "product", markers_path: str | Path = DEFAULT_MARKERS) -> None:
    markers = load_markers(markers_path)
    for s in public_text_strings(obj):
        for name, pattern in markers:
            if pattern.search(s):
                raise ValueError(f"{label} carries internal process wording ({name}): {s[:200]}")
