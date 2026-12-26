# SPDX-License-Identifier: GPL-3.0-only
"""Measure six released court meshes, including their non-horizontal margins.

Resolve the actual intersection of two sloping triangles, not just samples
or shared vertices. The centre paint can cover the apron; its concrete slab
and turf must never break through the apron, court paint or line work.
"""

from collections import Counter

import numpy as np
import shapely as sh
from course_beds import COURT, SOURCE
from game_relief import FACES, SOIL
from grade_surface import Grade
from survey import read

COLOURS = {
    (67, 115, 139, 0): "paint",
    (83, 133, 117, 0): "paint",
    (173, 89, 67, 0): "paint",
    (236, 233, 217, 0): "line",
    COURT: "margin",
    (121, 123, 114, 0): "slab",
}


def _soil_rim(folder):
    # Check every detailed page on both sides of each parcel. A gap can
    # involve a page that contains no pitch, including an unchanged neighbour.
    blocks = read(folder / "visible.json")
    tape = np.memmap(folder / "visible.bin", mode="r", dtype=FACES)
    active = np.repeat([r[2] == 0 for r in blocks], [r[-1] for r in blocks])
    t = tape["p"][active & np.isin(tape["ink"][:, 3], SOIL)].astype(float)
    x, z = t[:, :, 0], t[:, :, 2]
    near = ((x > 679) & (x < 737) & (z > 333) & (z < 376)) | (
        (x > 503) & (x < 569) & (z > 425) & (z < 467)
    )
    edges = Counter()
    for triangle in np.rint(t[near.any(axis=1)] * 1000).astype(int):
        for a, b in zip(triangle, np.roll(triangle, 1, axis=0), strict=True):
            edges[tuple(sorted((tuple(a), tuple(b))))] += 1
    return {edge for edge, count in edges.items() if count == 1}


def court_joins(base, client):
    original, installed = _soil_rim(base), _soil_rim(client)
    if not original or original != installed:
        raise ValueError("Open or displaced court edge", len(original - installed), len(installed - original))
    return {"unchangedBoundaryEdges": len(original)}


def _select(folder, boxes):
    """Include all WSP detail levels. Some linework is on smaller pages."""
    tape = np.memmap(folder / "visible.bin", mode="r", dtype=FACES)
    pieces = [[] for _ in boxes]
    for start in range(0, len(tape), 65536):
        part = tape[start : start + 65536]
        p = part["p"]
        x, z = p[:, :, 0], p[:, :, 2]
        left, right, top, bottom = x.min(1), x.max(1), z.min(1), z.max(1)
        for target, (a, b, c, d) in zip(pieces, boxes, strict=True):
            keep = (left <= c) & (right >= a) & (top <= d) & (bottom >= b)
            if keep.any():
                target.append(part[keep])
    if any(not p for p in pieces):
        raise ValueError("Incomplete court survey")
    return [np.concatenate(p) for p in pieces]


def _plane(p):
    return np.linalg.solve(np.column_stack((p[:, [0, 2]], np.ones(3))), p[:, 1])


def _higher(roof, substrate, plane):
    """Clip the substrate to its positive half-plane above the finish."""
    delta = substrate[:, 1] - (substrate[:, [0, 2]] @ plane[:2] + plane[2])
    if delta.max() <= 0.002:
        return None
    ring = []
    for i, j in ((0, 1), (1, 2), (2, 0)):
        a, b = substrate[i], substrate[j]
        h, k = delta[i], delta[j]
        if h > 0.002:
            ring.append(a[[0, 2]])
        if (h > 0.002) != (k > 0.002):
            ring.append((a + (b - a) * ((0.002 - h) / (k - h)))[[0, 2]])
    if len(ring) < 3:
        return None
    overlap = sh.Polygon(ring).intersection(roof)
    if overlap.area <= 1e-6:
        return None
    difference = _plane(substrate) - plane
    peak = np.max(sh.get_coordinates(overlap) @ difference[:2] + difference[2])
    return overlap, float(peak)


def _measure(rows, window, height, ground):
    surfaces = []
    for row in rows:
        ink = row["ink"]
        role = "soil" if ink[3] in SOIL else COLOURS.get(tuple(ink))
        if not role:
            continue
        p = row["p"].astype(float)
        if role in ("paint", "line"):
            # The shooting keys and hoops are separate raised details.
            nominal = height + (0.06 if role == "line" else 0)
            if np.max(abs(p[:, 1] - nominal)) > 0.004:
                continue
        tile = sh.Polygon(p[:, [0, 2]])
        if tile.area > 1e-6 and window.intersects(tile):
            surfaces.append((role, tile, p))
    paint = sh.union_all([tile for role, tile, _ in surfaces if role == "paint"])
    index = sh.STRtree([tile for _, tile, _ in surfaces])
    layers = {"paint": [], "line": [], "margin": []}
    issues = []
    worst = 0.0
    for role, tile, p in surfaces:
        if role not in layers:
            continue
        area = tile.intersection(window)
        if role == "margin":
            area = area.difference(paint)
        if area.area <= 1e-6:
            continue
        layers[role].append(area)
        plane = _plane(p)
        for i in index.query(area, predicate="intersects"):
            kind, _, other = surfaces[i]
            if kind not in ("soil", "slab", "margin") or kind == role:
                continue
            hit = _higher(area, other, plane)
            if hit:
                issues.append(hit[0])
                worst = max(worst, hit[1])
    outlines = {k: sh.union_all(v) for k, v in layers.items()}
    area = {k: round(v.area, 4) for k, v in outlines.items()}
    if area["paint"] < 220 or area["line"] < 20 or area["margin"] < 15:
        raise ValueError("Missing court, perimeter or markings")
    # Check the mounted contact representation independently of the mesh.
    left, top, right, bottom = outlines["paint"].bounds
    x, z = np.meshgrid(np.arange(left, right, 0.25), np.arange(top, bottom, 0.25))
    inside = sh.contains_xy(outlines["paint"], x, z)
    probes = np.column_stack((x[inside], np.zeros(inside.sum()), z[inside]))
    error = float(np.max(abs(ground(probes) - height)))
    return {
        "m2": area,
        "intrusionM2": round(sh.union_all(issues).area, 7),
        "peakM": round(worst, 6),
        "samples": len(probes),
        "maxBedErrorM": round(error, 6),
    }


def review_courts(client):
    source = read(SOURCE)
    meta = read(client / "capture.json")
    if not meta.get("authoringWorld") or any(source[k] != meta[k] for k in ("geometry", "contact")):
        raise ValueError("Rendered court survey required")
    frame = meta["frame"]
    grid = np.fromfile(client / "survey.i16", "<i2").reshape(frame["rows"], frame["cols"])
    ground = Grade(client, frame, grid)
    pitches = []
    for area in source["areas"]:
        for j, p in enumerate(area["pitches"]):
            # Stop at the local margin, before the neighbouring court.
            window = sh.Polygon(np.asarray(p) * 0.001).buffer(1.22, join_style="mitre")
            pitches.append((str(area["first"] + j), window, area["cm"] * 0.01))
    selected = _select(client, [w.bounds for _, w, _ in pitches])
    results = {
        key: _measure(rows, window, y, ground) for rows, (key, window, y) in zip(selected, pitches, strict=True)
    }
    if len(results) != 6 or any(r["intrusionM2"] or r["maxBedErrorM"] > 0.006 for r in results.values()):
        raise ValueError("Displaced course or exposed substrate", results)
    return results
