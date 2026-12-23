# SPDX-License-Identifier: GPL-3.0-only
"""Optional historical sketch overlay for a specific locally held campus plan.
Never turns a freehand stroke into a district, a road or a survey boundary.
"""

import argparse
from pathlib import Path

import numpy as np
import pymupdf
import shapely as sh

from ground import INPUT, cells, read, sha, write

PLAN = "ca9a39ad686de742e0bc8477ba9680eb726b345d65afd1ffa37fb5285a5ac50e"
# Midpoints between the two arcs on each track. Values in an aspect-preserved
# 1680-wide plot of THIS page. No external page or raster needed.
TRACKS = {
    922693989: [133.445, 450.625],
    969710160: [574.005, 316.635],
    865195424: [938.852, 716.4525],
    875393856: [1133.075, 506.515],
}
DIGITS = [[39], [40], [41], [42, 43, 44, 45], [46, 47], [48], [49], [50], [51], [52, 53]]


def projection():
    base = read(INPUT / "geo/base.json")
    shapes = {int(a["id"]): a for a in base["sport"]}
    import atlas

    targets = np.array([atlas.poly(shapes[i]).centroid.coords[0] for i in TRACKS])
    # Similarity with vertical axis flipped, no warping to particular streets.
    xy = np.array(list(TRACKS.values()))
    src = xy[:, 0] - 1j * xy[:, 1]
    dst = targets[:, 0] + 1j * targets[:, 1]
    a, b = np.linalg.lstsq(np.c_[src, np.ones(4)], dst, rcond=None)[0]

    def convert(points):
        v = np.asarray(points)
        y = (v[:, 0] - 1j * v[:, 1]) * a + b
        return np.c_[y.real, y.imag]

    err = abs(a * src + b - dst).round(2)
    return convert, dict(
        ids=list(TRACKS),
        px=xy.tolist(),
        xy=targets.round(3).tolist(),
        scale=float(abs(a)),
        residual=err.tolist(),
        maxError=float(err.max()),
    )


def trace(plan, out):
    if sha(plan) != PLAN:
        raise ValueError("different PDF, choose and check new landmark pairs and annotation IDs")
    _, zones = cells()
    convert, control = projection()
    with pymupdf.open(plan) as doc:
        p = doc[0]
        strokes = {}
        for i, a in enumerate(p.annots()):
            if a.type[0] != 15:
                continue
            lines = []
            for part in a.vertices:
                pts = (
                    np.array([list(pymupdf.Point(*q) * p.rotation_matrix) for q in part])
                    * 1680
                    / p.rect.width
                )
                lines.append(convert(pts).round(2).tolist())
            strokes[i] = lines
    if set(strokes) != set(range(23, 54)):
        raise ValueError("ink annotation layout changed")
    markers = []
    for number, group in enumerate(DIGITS, 1):
        coords = np.array([v for i in group for line in strokes[i] for v in line])
        p = (coords.min(axis=0) + coords.max(axis=0)) / 2
        district = next((k for k, g in zones.items() if g.covers(sh.Point(p))), None)
        markers.append(dict(id=number, xy=p.round(1).tolist(), districtAtDigit=district))
    doc = dict(
        schema=1,
        plan=PLAN,
        title="华南农业大学校园 · 现状总平面图",
        date="2009.01",
        note="手绘编号中心仅供查找，用四个运动场近似定位。手绘边界不闭合，不能推定界内归属。",
        control=control,
        markers=markers,
        strokes=[part for i in range(23, 39) for part in strokes[i]],
    )
    write(out, doc)
    print(control)
    print("digit centres:", [(m["id"], m["districtAtDigit"]) for m in markers])


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("pdf", type=Path)
    cli.add_argument("out", type=Path)
    a = cli.parse_args()
    trace(a.pdf, a.out)
