# SPDX-License-Identifier: GPL-3.0-only
"""Refit the original 16-strip lawn between lake road and the 13th dorm.

The district model was split by material. Its kerb and grass belong to
different GLBs, and part of its ground is an aperture with explicit land
triangles. The level baked into the lawn predates the raised plinth.
"""

from hashlib import sha256

import numpy as np
import shapely as sh
from shore_strip import fill
from shore_support import project
from stitch import signed
from street_clearance import graded
from survey import read
from west_course import fade, regrade


def profiles(lawn, lake):
    """Reconstruct the author's strips. The entire curb must be welded."""
    m = lawn.reshape(105, 16, 2, 3, 3)
    rows = np.concatenate((m[:, :, 0, 0], m[:, -1:, 0, 1]), axis=1)
    last = np.concatenate((m[-1:, :, 0, 2], m[-1:, -1:, 1, 2]), axis=1)
    rows = np.concatenate((rows, last))
    a, b, d, c = rows[:-1, :-1], rows[:-1, 1:], rows[1:, :-1], rows[1:, 1:]
    kerb = np.vstack((lake[68:278:2, 1], lake[277, 2]))
    if (
        not np.array_equal(m[:, :, 0], np.stack([a, b, d], 2))
        or not np.array_equal(m[:, :, 1], np.stack([d, b, c], 2))
        or not np.array_equal(kerb, rows[:, 0])
    ):
        raise ValueError("unwelded road, sidewalk or planted verge")
    return rows


def contacts(capture, recipe):
    table = np.memmap(capture / "active.bin", mode="r", dtype="<f4").reshape(-1, 3, 3)
    at = 0
    pages = {}
    for key, n, _, _ in read(capture / "active.json"):
        if key in recipe["land"]:
            p = table[at : at + n].astype(float)
            tag = sha256(np.rint(p * 1000).astype("<i4").tobytes()).hexdigest()[:16]
            if tag != recipe["land"][key] or key in pages:
                raise ValueError("check changed dormitory contact " + key)
            pages[key] = p
        at += n
    if at != len(table) or pages.keys() != recipe["land"].keys():
        raise ValueError("missing dormitory controls")
    return pages


def frontage(course, capture, grade):
    spec = course.recipe["frontage"]
    pages = contacts(capture, spec)
    lawn = course.lawn
    lake = course.lake
    p = lawn.positions()
    profiles0 = profiles(p[lawn.index], lake.positions()[lake.index])
    land = np.concatenate(
        [t for name, t in pages.items() if name.startswith("surface.land.")]
    )
    surface = profiles0.copy()
    x, y, z = surface.reshape(-1, 3).T
    height = grade(surface).ravel()
    # Omitted cells use the clipped terrain faces, not the latent grid
    # behind the dorm. Sample the last few cm just outside the footing.
    crest = (z > -402.41) & (x >= -1106.08) & (x < -1087)
    level = np.full_like(x, -np.inf)
    project(level, x, np.where(crest, -402.41, z), land)
    h = np.where(np.isfinite(level), level, height)
    # Keep the east and west slab undersides clear. Use the actual two
    # floor heights and taper into the plinth over the dividing pier.
    floors = pages["surface.hs17-floor.-35.-13"]
    west, east = floors[:, :, 1].min(), floors[:, :, 1].max()
    if abs(west - 2.71) > 0.001 or abs(east - 3) > 0.001:
        raise ValueError("changed dormitory slab")
    cap = west - 0.075 + (east - west) * fade((x + 1100.98) / 0.32)
    h = np.where((z > -405.42) & (x < -1084), np.minimum(cap, h), h)
    # Preserve the entire sidewalk seam and the two unchanged ends.
    distance = np.linalg.norm(surface[:, :, ::2] - surface[:, :1, ::2], axis=-1)
    station = np.arange(len(surface))[:, None]
    blend = fade((station - 21) / 4) * fade((90 - station) / 3) * fade(distance / 0.42)
    y += blend.ravel() * (h - 0.012 - y)
    new = surface.reshape(-1, 3)
    levels = {tuple(pt[::2]): pt[1] for pt in new}
    if len(levels) != len(new):
        raise ValueError("folded dormitory verge")
    # The source has split normals and UV seams. All duplicates at a knot
    # must receive the exact same millimetre even across material islands.
    values = np.array([levels[tuple(pt[::2])] for pt in p])
    patch = regrade(spec, lawn, np.arange(len(p)), values, bank=True)
    patch["bank"] = [len(lawn.index)]
    profiles(graded(lawn, patch), lake.positions()[lake.index])
    count, total = spec["retired"]
    idx = course.old.index
    if total != len(idx) or np.intersect1d(idx[:count], idx[count:]).size:
        raise ValueError("legacy road no longer isolated")
    # Coverage in projection is checked again against the quantised
    # replacement when both WSP pieces are present, before emitting a layer.
    return patch, {
        "asset": course.recipe["bank"]["asset"],
        "part": spec["oldRoad"],
        "sha256": course.recipe["bank"]["sha256"],
        "vertices": len(course.old.positions()),
        "rows": [],
        "retired": [count, total],
    }


def weld(course, parts):
    """Join the two exported lawn strips without adding an intervening skin.
    The old hsyard bank has 25 edge knots and its neighbour has 22. Share
    every knot of the shorter row, linearly splitting only the three longer
    edges. Target coordinates use micrometres so they round to the same
    float32 as the adjacent GLB, including at low camera angles.
    """
    edits = {p["part"]: p for p in parts}
    front = graded(course.lawn, edits[course.recipe["frontage"]["part"]])
    rim = profiles(front, graded(course.lake, None))[10:32, -1]
    bank = course.bank
    edit = edits[course.recipe["bank"]["part"]]
    ids = np.unique(bank.index[: course.recipe["bank"]["turf"]])
    xyz = bank.positions()
    ids = ids[xyz[ids, 2] == -402.0]
    key = np.rint((rim[:, 0] + 1118) * 2)
    stations = (xyz[ids, 0] + 1118) * 2
    if (
        len(ids) != 72
        or np.intersect1d(ids, np.array(edit["rows"])[:, 0]).size
        or not np.array_equal(np.unique(stations), np.arange(25))
        or np.any(np.diff(key) < 1)
        or key[0] != 0
        or key[-1] != 24
    ):
        raise ValueError("changed paired grass edges")
    goal = np.column_stack([np.interp(stations, key, v) for v in rim.T])
    if abs(goal - xyz[ids]).max() > 0.8:
        raise ValueError("bank mismatch exceeds seam width")
    edit["weld"] = (
        np.column_stack([ids, np.rint(xyz[ids] * 1000), np.rint(goal * 1e6)])
        .astype(int)
        .tolist()
    )
    fitted = graded(bank, edit)[: course.recipe["bank"]["turf"]]
    area = np.cross(fitted[:, 1] - fitted[:, 0], fitted[:, 2] - fitted[:, 0])[:, 1]
    if area.min() <= 0:
        raise ValueError("weld folds over")
    for j, k in enumerate(key):
        matching = goal[stations == k]
        if not len(matching) or np.max(abs(matching - rim[j])) > 1e-6:
            raise ValueError("missed seam knot")


def patches(course, parts, grade):
    changes = {p["part"]: p for p in parts}
    mesh = graded(course.part, changes[course.source["part"]])
    spec = course.recipe["frontage"]
    lake = graded(course.lake, changes[spec["kerb"]])
    lawn = graded(course.lawn, changes[spec["part"]])
    rows = profiles(lawn, lake)
    bank = graded(course.bank, changes[course.recipe["bank"]["part"]])
    anchor = np.unique(
        bank[(bank[:, :, 0] == -1118.0) & (bank[:, :, 2] == -401.5)], axis=0
    )
    if len(anchor) != 1:
        raise ValueError("changed retaining bank")
    # Both WSP frames share a two millimetre lattice. Lock their edge to a
    # single set of world coordinates before translating to the local pages.
    prior = course.old.positions()[course.old.index[: spec["retired"][0]]]
    old = prior.reshape(-1, 3)
    tip = old[np.argmax(old[:, 0])].copy()
    tip[::2] += [0.042, 0.085]
    tip[1] = grade(tip[None])[0] + 0.024
    lip = mesh[:278].reshape(-1, 3)
    lip = np.unique(
        lip[(lip[:, 0] == -1122) & (lip[:, 2] >= -405) & (lip[:, 2] <= -402)], axis=0
    )
    if len(lip) != 4 or abs(tip[0] + 1120.51) > 0.01:
        raise ValueError("changed road end")
    # Run a short tongue beneath the lane and the 1 m concrete apron.
    # This closes their acute corner without letting either edge flicker.
    lip[:, 0] -= 0.012
    lip[:, 1] -= 0.008
    end = rows[0, -1]
    curb = lake[68, 0].copy()
    curb[0] += 0.018
    curb[1] -= 0.018
    jut = np.vstack([lip, tip, end, rows[0, 0], curb])
    paving = np.array(fill(np.rint(jut * 500).astype(int)))
    # Only the first 10 knots outside the dorm bank reach the WSP turf.
    high = rows[:11, -1].copy()
    high[1:, 2] -= 0.006
    high[1:, 1] -= 0.040
    anchor[:, 0] += 0.006
    anchor[:, 1] -= 0.018
    lower = np.array([[-1120.50, 0.0, -401.86], [-1119.50, 0.0, -402.0]])
    lower[:, 1] = grade(lower) - 0.036
    apron = np.vstack([lip[-1], tip, high, anchor[::-1], lower[::-1]])
    turf = np.array(fill(np.rint(apron * 500).astype(int)))
    cover = np.concatenate([mesh[:406], lake[:278], lawn, paving * 0.002, turf * 0.002])
    retired = sh.union_all(sh.polygons(prior[:, :, ::2]))
    surface = sh.union_all(sh.polygons(cover[:, :, ::2]))
    missing = retired.difference(surface).area
    if missing > 1e-6 or not 6.57 < retired.area < 6.59:
        raise ValueError(f"uncovered road remnant {missing:.7f} / {retired.area:.4f}")
    return (
        paving,
        turf,
        {
            "retiredM2": round(retired.area, 4),
            "exposedM2": round(missing, 7),
            "pavingM2": round(sum(map(signed, paving)) * 0.5 / 250000, 4),
            "turfM2": round(sum(map(signed, turf)) * 0.5 / 250000, 4),
        },
    )
