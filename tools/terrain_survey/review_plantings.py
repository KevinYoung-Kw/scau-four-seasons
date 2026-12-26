# SPDX-License-Identifier: GPL-3.0-only
"""Intersect planted soil with a signed, individual walk mesh in world space.

A sample every metre misses long thin spikes. For each pair of upward faces,
the vertical difference is affine on their common convex polygon. Its extrema
occur at vertices. Clip by zero to report actual exposed ground area, counting
overlapping support triangles once. Only use an identified, single level.
"""

import sys
from pathlib import Path

import numpy as np
import shapely as sh

from game_relief import ENGINE, FACES, SOIL
from survey import read


def inside_box(points, lo, hi):
    size = np.cross(points[:, 1] - points[:, 0], points[:, 2] - points[:, 0])[:, 1]
    return (size > 0.000001) & (points.min(1) <= hi).all(1) & (points.max(1) >= lo).all(1)


def walk_mesh(asset, root, node, lo, hi):
    sys.path.append(str(ENGINE / "scripts/inspection/sitefit"))
    from fixed import Model

    surface = []
    for part in Model(asset, root).parts():
        if part.node["name"] != node:
            continue
        low, high = part.boxes
        for instance in np.flatnonzero((low <= hi).all(1) & (high >= lo).all(1)):
            points = part.positions(instance)[part.index]
            surface.append(points[inside_box(points, lo, hi)])
    return np.concatenate(surface).astype(float) if surface else np.empty((0, 3, 3))


def soil_scene(folder, lo, hi):
    rows = read(folder / "visible.json")
    tape = np.memmap(folder / "visible.bin", dtype=FACES, mode="r")
    end = np.cumsum([row[-1] for row in rows])
    if not len(rows) or end[-1] != len(tape):
        raise ValueError("incomplete soil capture")
    # Query all three corners, including abnormally long triangles crossing
    # the box. There is no assumption about the farthest point on a page.
    solid = np.repeat(
        [r[2] == 0 and not (r[0] == "f647a6b352435262" and r[1] == 4) for r in rows], [r[-1] for r in rows]
    )
    selected = np.flatnonzero(solid & np.isin(tape["ink"][:, 3], SOIL))
    ids = []
    for start in range(0, len(selected), 50000):
        group = selected[start : start + 50000]
        points = tape["p"][group].astype(float)
        ids.extend(group[inside_box(points, lo, hi)].tolist())

    def label(i):
        slot = ids[i]
        page, chunk, _, fragment, *_ = rows[np.searchsorted(end, slot, side="right")]
        return [page, chunk, fragment, int(tape[slot]["face"])]

    return tape["p"][np.array(ids, dtype=int)].astype(float), label


def planes(mesh):
    matrix = np.concatenate([mesh[:, :, ::2], np.ones((len(mesh), 3, 1))], axis=2)
    return np.linalg.solve(matrix, mesh[:, :, 1, None])[:, :, 0]


def exposed_polygon(xz, gap):
    """Half-plane clipping for a convex CCW or CW ring without its final duplicate."""
    ring = []
    for i, v in enumerate(xz):
        a, b = gap[i - 1], gap[i]
        if (a > 0) != (b > 0):
            ring.append(xz[i - 1] + (v - xz[i - 1]) * (a / (a - b)))
        if b > 0:
            ring.append(v)
    if len(ring) >= 3:
        return sh.Polygon(ring)
    return sh.Polygon()


def overlap(deck, soil, lo, hi, label=None):
    if not len(deck) or not len(soil):
        return {"status": "missing-geometry"}
    clip = sh.box(lo[0], lo[2], hi[0], hi[2])
    a = sh.polygons(deck[:, :, ::2])
    b = sh.polygons(soil[:, :, ::2])
    left, right = sh.STRtree(b).query(a, predicate="intersects")
    common = sh.intersection(sh.intersection(a[left], b[right]), clip)
    live = sh.area(common) > 1.0e-9
    if not np.any(live):
        return {"status": "disjoint"}
    left, right, common = left[live], right[live], common[live]
    xz, j = sh.get_coordinates(common, return_index=True)
    delta = planes(soil)[right] - planes(deck)[left]
    gap = (np.c_[xz, np.ones(len(xz))] * delta[j]).sum(1)
    high = int(np.argmax(gap))
    end = np.cumsum(sh.get_num_coordinates(common))
    exposed = []
    for i in np.unique(j[gap > 1.0e-7]):
        part = slice(end[i - 1] if i else 0, end[i] - 1)
        exposed.append(exposed_polygon(xz[part], gap[part]))
    return {
        "status": "checked",
        "deckFaces": len(deck),
        "grassFaces": len(soil),
        "intersectionM2": round(float(sh.area(sh.union_all(common))), 5),
        "aboveM2": round(float(sh.area(sh.union_all(exposed))), 6) if exposed else 0.0,
        "highestM": round(float(gap[high]), 5),
        "xz": xz[high].round(4).tolist(),
        "soil": label(right[j[high]]) if label else None,
    }


def review(base, client, fixed, root=ENGINE):
    assets = read(fixed)
    data = {r["asset"]: r for r in assets["files"]}
    checks = []
    for rec in read(Path(__file__).with_name("planting_checks.json")):
        check = dict(rec)
        checks.append(check)
        asset = data.get(rec["asset"])
        if not asset or asset["sha256"] != rec["sha256"]:
            # A remade building may have different level names or stairs.
            # Keep it as a pending author review rather than a false pass.
            check["status"] = "source-changed"
            continue
        lo, hi = np.array(rec["bounds"], dtype=float).reshape(2, 3)
        deck = walk_mesh(asset, root, rec["node"], lo, hi)
        for name, folder in (("before", base), ("after", client)):
            soil, label = soil_scene(folder, lo, hi)
            check[name] = overlap(deck, soil, lo, hi, label)
        result = check["after"]
        check["status"] = "clear" if result["status"] == "checked" and result["highestM"] < 0 else "review"
    return checks
