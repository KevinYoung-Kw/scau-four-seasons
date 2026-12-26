# SPDX-License-Identifier: GPL-3.0-only
"""Verify a mounted junction without relying on sample spacing or the bake receipt."""

import sys

import numpy as np
from grade_surface import Grade
from review_plantings import inside_box, overlap, soil_scene
from review_relief import metrics, read_grade, tree_support
from street_clearance import decks, graded
from street_fixtures import bind, boxes, poles
from survey import read
from west_course import Course


def supports(folder, lo, hi, apron):
    """Active upward faces in the same storey as the turn and landing."""
    raw = np.memmap(folder / "active.bin", mode="r", dtype="<f4").reshape(-1, 3, 3)
    offset = 0
    matches = []
    for _page, count, tag, solid in read(folder / "active.json"):
        group = raw[offset : offset + count]
        offset += count
        if solid and tag in ("roadbed-edge", "relief-kerb", "hsreal-east-steps", apron):
            live = group[inside_box(group, lo, hi)]
            if len(live):
                matches.append(live)
    if offset != len(raw) or not matches:
        raise ValueError("missing active contacts at western street")
    return np.concatenate(matches).astype(float)


def scene(course, folder, parts, lo, hi):
    pavement, entry = decks(course, parts)
    street = graded(
        course.part,
        next((r for r in parts if r["part"] == course.source["part"]), None),
    )
    apron = street[:278]
    surface = course.recipe["bank"]
    part = next((row for row in parts if row["part"] == surface["part"]), None)
    bank = graded(course.bank, part)[: surface["turf"]]
    bank = bank[inside_box(bank, lo, hi)]
    waterway = course.recipe["frontage"]
    lake = graded(
        course.lake, next((v for v in parts if v["part"] == waterway["kerb"]), None)
    )
    lawn = graded(
        course.lawn, next((v for v in parts if v["part"] == waterway["part"]), None)
    )
    soil, source = soil_scene(folder, lo, hi)
    sill = course.verify_sill(folder)
    to_door = hi.copy()
    to_door[0] = course.entrance["landing"][-1][0]
    intersections = {
        "roadSoil": overlap(pavement, soil, lo, hi, source),
        "roadBank": overlap(pavement, bank, lo, hi),
        "rampSoil": overlap(entry, soil, lo, to_door, source),
        "rampBank": overlap(entry, bank, lo, to_door),
        "squareSoil": overlap(apron, soil, lo, hi, source),
        "squareTurn": overlap(pavement, apron, lo, hi),
        "squareBelowLane": overlap(lake[:12], apron, lo, hi),
        "rampToe": overlap(pavement, entry, lo, hi),
        "jambOutside": overlap(entry, soil, [to_door[0], lo[1], lo[2]], hi, source),
    }
    meta, grid, trees = read_grade(folder)
    grade = Grade(folder, meta["frame"], grid)
    x, z = np.meshgrid(
        np.arange(lo[0] + 0.13, hi[0], 0.13), np.arange(lo[2] + 0.11, hi[2], 0.13)
    )
    at = np.column_stack((x.ravel(), np.zeros(x.size), z.ravel()))
    at[:, 1] = grade(at)

    def top(mesh):
        return at[:, 1] - tree_support(mesh, at, upper=True)[0]

    road = top(pavement)
    ramp = top(entry)
    square = top(apron)
    # The road then crosses an oblique junction. The six triangles
    # meeting the bottom tread are also a visible, walkable landing.
    walk = np.fmax(np.fmax(road, ramp), square)
    junction = np.isfinite(square)
    walk[junction] = np.fmax(walk, np.fmax(top(lake[:12]), top(lake[278:284])))[
        junction
    ]
    supported = top(supports(folder, lo, hi, course.entrance["support"]))
    at[:, 1] = np.fmax(at[:, 1], supported)
    landing = top(sill)
    at[:, 1] = np.where(np.isfinite(landing), landing, at[:, 1])
    # Compare both the hidden soil and the final upper road at identical
    # points. The ground sheet below a road is not a surface to walk on.
    m = np.isfinite(walk) & (at[:, 0] <= to_door[0])
    grass = np.fmax(top(soil), top(bank))

    def sample(level, area):
        diff = (level - at[:, 1])[area]
        if not len(diff) or not np.any(np.isfinite(diff)):
            return metrics(diff)
        worst = np.nanargmax(np.abs(diff))
        return {
            **metrics(diff),
            "worst": at[area][worst].round(4).tolist(),
            "visibleM": round(float(level[area][worst]), 4),
        }

    stems = trees[[8532, 4491, 8583], :3]
    distance = tree_support(lawn, stems)[0]
    if not np.all(np.isfinite(distance)):
        raise ValueError("unresolved bank planting")
    return {
        "intersections": intersections,
        "frontageRootsM": dict(
            zip(("8532", "4491", "8583"), distance.round(5).tolist(), strict=True)
        ),
        "footway": {
            "road": sample(walk, m & np.isfinite(road)),
            "square": sample(walk, m & np.isfinite(square)),
            "ramp": sample(walk, m & np.isfinite(ramp) & ~np.isfinite(road)),
            "underlyingGrass": sample(grass, m),
            "pavedSurface": sample(walk, m),
        },
    }


def review(engine, base, client):
    sys.path.append(str(engine / "scripts/inspection/sitefit"))
    from grade_models import mounted_grades

    atlas = read(engine / "content/campus/atlas.json")
    course = Course(engine, atlas)
    parts = mounted_grades(read(client / "capture.json")["layers"], engine)
    parts = [p for group in parts.values() for p in group.values()]
    lo, hi = np.array([[-1135.0, -5.3, -409.0], [-1085.0, 4.0, -355.0]])
    posts = poles(engine, atlas)
    before = scene(course, base, [], lo, hi)
    after = scene(course, client, parts, lo, hi)
    before["lighting"] = bind(posts, boxes(base))[1]
    after["lighting"] = bind(poles(engine, atlas, parts), boxes(client))[1]
    return {"before": before, "after": after}


def require_clear(report):
    """Fail the bake on a hidden walking surface, conflicting ground or
    a missing fixture. Count the exposed deck only once at transitions."""
    now = report["after"]
    for name, test in now["intersections"].items():
        if test["status"] != "checked" or test["aboveM2"] or test["highestM"] >= 0:
            raise ValueError("surface conflict at " + name)
    for name in ("road", "square", "ramp", "pavedSurface"):
        q = now["footway"][name]
        if not q["samples"] or q["missing"] or q["over8cm"]:
            raise ValueError("visible and supported heights disagree at " + name)
    if any(abs(gap) > 0.08 for gap in now["frontageRootsM"].values()):
        raise ValueError("planted slope no longer meets the dormitory trees")
    lamps = now["lighting"]
    if not lamps["posts"] or lamps["moved"] or lamps["maxGapM"] > 0.012:
        raise ValueError("unmatched lamp base")
