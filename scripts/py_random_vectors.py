#!/usr/bin/env python3
"""Writes convex/lib/pyRandom.vectors.json from Python's own random module, for the TypeScript port in
convex/lib/pyRandom.ts. Synthetic populations only. Run from the repository root:

    python3 scripts/py_random_vectors.py
"""

import hashlib
import json
import random
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "convex" / "lib" / "pyRandom.vectors.json"


def seed_for(batch_id, draw):
    return int(hashlib.sha256(f"first-batch-sample|{batch_id}".encode("utf-8")).hexdigest()[:16], 16) + (draw - 1)


def population(n, tag):
    return [f"syn:{tag}:{i:05d}" for i in range(n)]


def main():
    seeds = [0, 1, 42, 2**32 - 1, 2**32, 2**53 - 1, 2**53, 2**53 + 1, 2**63 + 12345, 2**64 - 1, 2**64 + 7, 2**96 + 3]
    seeds += [seed_for(f"syn-source batch-{b:02d}", d) for b in (1, 2, 14) for d in (1, 2, 3)]
    words = []
    for s in seeds:
        r = random.Random(s)
        words.append({"seed": str(s), "getrandbits32": [r.getrandbits(32) for _ in range(5)],
                      "getrandbits": [[k, str(r.getrandbits(k))] for k in (1, 7, 31, 33, 64, 100)],
                      "randbelow": [[n, r._randbelow(n)] for n in (1, 2, 3, 85, 86, 1000, 2**31 + 1)]})
    samples = []
    for s in seeds:
        for n in (1, 5, 6, 20, 21, 50, 85, 86, 200, 978):
            for k in sorted({min(20, n), min(1, n), min(6, n), min(30, n)}):
                pool = population(n, "kit")
                samples.append({"seed": str(s), "n": n, "k": k, "refs": random.Random(s).sample(pool, k)})
    draws = []
    for b in (1, 2, 14):
        batch_id = f"syn-source batch-{b:02d}"
        for n in (12, 85, 86, 840):
            pop = population(n, f"b{b}")
            for d in (1, 2, 3):
                seed = seed_for(batch_id, d)
                draws.append({"batch_id": batch_id, "draw": d, "seed": str(seed), "population": pop,
                              "refs": sorted(random.Random(seed).sample(sorted(pop), min(20, len(pop))))})
    out = {"schema": "py-random-vectors/1", "python": sys.version.split()[0], "words": words, "samples": samples, "draws": draws}
    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"wrote {OUT.name}: {len(words)} seeds, {len(samples)} samples, {len(draws)} draws")


if __name__ == "__main__":
    main()
