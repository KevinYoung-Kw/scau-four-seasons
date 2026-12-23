# SPDX-License-Identifier: GPL-3.0-only
"""Check full nominal road widths against every affected triangle on both lattices."""

from pathlib import Path
import argparse
from collections import Counter

import numpy as np
import shapely as sh

from ground import X0, Y0, STEP, Snapshot, height, read, sha, table, write


def changed_triangles(delta, x0, y0, step):
    """Include all triangles touching a changed vertex. Keep the source B-C diagonal."""
    h, w = delta.shape
    result = []
    for cols, rows in [([0, 0, 1], [0, 1, 0]), ([1, 0, 1], [0, 1, 1])]:
        mask = np.zeros((h - 1, w - 1), bool)
        for i, j in zip(cols, rows):
            mask |= delta[j : j + h - 1, i : i + w - 1] != 0
        y, x = np.nonzero(mask)
        result.append(np.stack([x0 + (x[:, None] + cols) * step, y0 - (y[:, None] + rows) * step], axis=-1))
    return sh.polygons(np.concatenate(result))


def classify(road, width, tree):
    if width <= 0 or not road.length:
        raise ValueError("need a width and a polyline")
    if not len(tree):
        return None, "clear"
    near = tree.geometries[tree.nearest(road)]
    d = road.distance(near) - width / 2.0
    return round(float(d), 4), ("overlap" if d < -1e-6 else "within-1m" if d < 1 else "clear")


def assess(ways, diff, x0, y0, step):
    changed = changed_triangles(diff, x0, y0, step)
    tree = sh.STRtree(changed)
    records = {key: classify(g, w, tree) for key, _, w, _, g in ways}
    counts = Counter(tag for dist, tag in records.values())
    distances = [r[0] for r in records.values() if r[0] is not None]
    return records, dict(
        triangles=len(changed), roads=len(records), counts=dict(counts), closestM=min(distances, default=None)
    )


def check(live, base, review, dest):
    second = read(review)
    matches = second["compatibility"]
    origin = read(base / "report.json")
    if (
        not matches["reusable"]
        or matches["current"] != live.source()
        or matches["previous"] != origin["live"]
        or sha(base / "elevation.npz") != origin["stored"]
    ):
        raise ValueError("different survey or installation")
    ways = live.ways()
    with np.load(base / "elevation.npz") as data:
        mm = data["delta"]
    rows, cols = np.indices(live.shape)
    cm = np.rint(height(mm, live.a + cols * live.step, -live.b - rows * live.step) * 0.1).astype(np.int32)
    if np.count_nonzero(cm) != second["export"]["cmNodes"]:
        raise ValueError("different quantization")
    original, first = assess(ways, mm, X0, Y0, STEP)
    export, last = assess(ways, cm, live.a, -live.b, live.step)
    detail = [
        dict(
            id=k,
            name=n,
            kind=t,
            width=w,
            src=original[k][0],
            sourceState=original[k][1],
            game=export[k][0],
            gameState=export[k][1],
        )
        for k, n, w, t, _ in ways
    ]
    dest.mkdir(parents=True, exist_ok=False)
    detail.sort(key=lambda q: min((d for d in (q["src"], q["game"]) if d is not None), default=0))
    table(
        dest / "corridors.csv",
        detail,
        dict(
            id="路段",
            name="名称",
            kind="分类",
            width="名义全宽米",
            src="原网接近距离米",
            sourceState="原网",
            game="厘米网接近距离米",
            gameState="厘米网",
        ),
    )
    stats = dict(
        schema=1,
        world=live.doc["world"],
        lattice=origin["stored"],
        source=first,
        game=last,
        note="变化三角形到装配道路中心线的平面最短距离减半幅路宽。负数表示可能影响路面。此项只量新增影响，不检验既有接缝。",
    )
    write(dest / "corridors.json", stats)
    print(stats)
    if any(d["counts"].get("overlap") for d in [first, last]):
        raise ValueError("review trial overlap in corridors.csv")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for k in ("live", "base", "review", "out"):
        p.add_argument(k, type=Path)
    a = p.parse_args()
    check(Snapshot(a.live), a.base, a.review, a.out)
