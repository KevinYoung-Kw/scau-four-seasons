# SPDX-License-Identifier: GPL-3.0-only
"""Explain missing tree-centre hits without accepting distant geometry as support.

Compare the centre with eight nearby probes and retain a pointer to the
closest visible horizontal piece. Heights are relative to the original root,
not to the potentially sloping ground at each probe.
"""

import argparse
import math
from collections import Counter
from pathlib import Path

from game_relief import ENGINE
from root_contacts import Roots, matched
from survey import read, write

RADIUS = 0.35
REACH = 4.0
DIRECTIONS = 8


def neighborhood(row):
    x, y, z = row["p"]
    yield row
    for k in range(DIRECTIONS):
        angle = k * math.tau / DIRECTIONS
        yield {**row, "p": [x + RADIUS * math.cos(angle), y, z + RADIUS * math.sin(angle)]}


def classify(points):
    def near(q):
        return q["deltaM"] is not None and -0.6 <= q["deltaM"] <= 1.0

    center = points[0]
    if near(center):
        raise ValueError("centre no longer missing, rerun root_contacts.py")
    close = [p for p in points[1:] if near(p)]
    nearest = min(close, key=lambda p: abs(p["deltaM"]), default=None)
    if nearest:
        kind = "nearby"
    elif center["deltaM"] is None:
        kind = "no-level"
    else:
        kind = "lower-level" if center["deltaM"] > 0 else "upper-level"
    return {**center, "kind": kind, "ringHits": len(close), "nearby": nearest}


def context(scene, index, fixed, contacts, root=ENGINE):
    data, assets = matched(scene, index, fixed)
    findings = read(contacts)
    if findings["world"] != data["world"] or [q["id"] for q in findings["points"]] != [
        r["id"] for r in data["rows"]
    ]:
        raise ValueError("old contact report or different row order")
    missing = [r for r, q in zip(data["rows"], findings["points"]) if q["source"] is None]
    rows = [p for row in missing for p in neighborhood(row)]
    result = []
    if rows:
        roots = Roots({"rows": rows}, above=REACH, below=REACH)
        roots.pages(scene)
        roots.models(assets, root)
        probes = roots.report(data)["points"]
        stride = DIRECTIONS + 1
        result = [classify(probes[k : k + stride]) for k in range(0, len(rows), stride)]
    return {
        "version": 1,
        "world": data["world"],
        "radius": RADIUS,
        "maxDifference": REACH,
        "directions": DIRECTIONS,
        "count": len(missing),
        "summary": dict(Counter(q["kind"] for q in result)),
        "points": result,
    }


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("job", type=Path)
    cli.add_argument("output", type=Path)
    args = cli.parse_args()
    d = args.job
    result = context(
        d / "samples/client", d / "tree-roots.json", d / "samples/fixed.json", d / "root-contacts.json"
    )
    write(args.output, result)
    print(result["summary"])
