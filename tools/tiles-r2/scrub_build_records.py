#!/usr/bin/env python3
"""Scrub build-machine identities and private paths from the public tile records.

The 2026-10-07 manifests, validation reports, changelog entries and build scripts
recorded the build machine's name and the absolute paths of its work directories.
The public information boundary keeps machine identities and storage layouts out of
the public repository, so this script rewrites them to neutral placeholders:

  <host>:<absolute path>/<name>.pmtiles  -> build-cache:<name>.pmtiles
  <private work directory>/...           -> <work>/...
  <private archive directory>/...        -> <archive>/...

The build scripts no longer write either form (build_tiles_v2._cache_uri and
_public_paths), so this script is a repair for records made before that change.
Host names are not listed here, because the list would itself disclose them: the
leak check adds the patterns in the file named by the PUBLIC_BOUNDARY_PATTERNS_FILE
environment variable (one regular expression per line), which the project keeps out of
the repository.

Digests, counts and manifest ids are untouched: a manifest id hashes the archive
digests and the build parameters, not the file locations. Run from the repository
root; `--check` only reports what remains.
"""
from __future__ import annotations

import os
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
TARGETS = [
    "CHANGELOG.md",
    "tools/tiles-r2/README.md",
    "tools/tiles-r2/build_tiles_v2.py",
    "tools/tiles-r2/build_places_v2.py",
    "tools/tiles-r2/run_tiles_v2.sh",
    "tools/tiles-r2/run_places_v2.sh",
    *sorted(str(p.relative_to(REPO)) for p in (REPO / "tools/tiles-r2/manifests").glob("*")),
]
HOME = r"(?:/Users/[^/\s\"']+|/home/[^/\s\"']+|~)"
# order matters: the specific archive and work-directory shapes first, the bare prefixes last
RULES = [
    (re.compile(r"\b[A-Za-z0-9][A-Za-z0-9-]*:" + HOME + r"/[A-Za-z0-9._/-]*/([A-Za-z0-9._-]+\.(?:pmtiles|mbtiles|ndjson|json))"),
     r"build-cache:\1"),
    (re.compile(HOME + r"/tiles-archive-[0-9-]+/tiles-migration/"), "<archive>/"),
    (re.compile(HOME + r"/tiles-build-[0-9-]+/work-fallback/"), "<work-fallback>/"),
    (re.compile(HOME + r"/tiles-build-[0-9-]+/places-v2/?"), "<work-places>/"),
    (re.compile(HOME + r"/tiles-build-[0-9-]+/v3/work/?"), "<work>/"),
    (re.compile(HOME + r"/tiles-build-[0-9-]+/work/?"), "<work>/"),
    (re.compile(HOME + r"/tiles-build-[0-9-]+/?"), "<work>/"),
    (re.compile(r"<work>//"), "<work>/"),
]


def boundary_patterns(env=None):
    """The private patterns from the file named by PUBLIC_BOUNDARY_PATTERNS_FILE: one regular expression per
    line; blank lines and lines starting with # are skipped; a leading (?i) makes a pattern case-insensitive."""
    path = (os.environ if env is None else env).get("PUBLIC_BOUNDARY_PATTERNS_FILE", "")
    raw = Path(path).read_text(encoding="utf-8") if path else ""
    out = []
    for line in raw.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        flags = 0
        if line.startswith("(?i)"):
            line, flags = line[4:], re.I
        out.append(re.compile(line, flags))
    return out


_GENERIC = re.compile(r"/Users/[A-Za-z]|\b[A-Za-z0-9][A-Za-z0-9-]*:(?:/Users/|/home/|~/)"
                      r"|[~]/tiles-|\$\{HOME\}/tiles-")


class _Leak:
    """The generic private-path pattern plus the private patterns from the environment, read once."""

    def __init__(self):
        self.patterns = [_GENERIC, *boundary_patterns()]

    def search(self, text):
        for pattern in self.patterns:
            m = pattern.search(text)
            if m:
                return m
        return None


LEAK = _Leak()


def scrub(text):
    for pattern, repl in RULES:
        text = pattern.sub(repl, text)
    return text


def main():
    check = "--check" in sys.argv
    leaks = []
    for rel in TARGETS:
        path = REPO / rel
        if not path.is_file():
            continue
        before = path.read_text(encoding="utf-8")
        after = before if check else scrub(before)
        if not check and after != before:
            path.write_text(after, encoding="utf-8")
            print(f"scrubbed {rel}")
        for i, line in enumerate(after.splitlines(), 1):
            if LEAK.search(line):
                leaks.append(f"{rel}:{i}")
    if leaks:
        print("remaining private strings (lines only; edit them by hand):", file=sys.stderr)
        for leak in leaks:
            print(" ", leak, file=sys.stderr)
        sys.exit(1)
    print("no private strings remain in the tile records")


if __name__ == "__main__":
    main()
