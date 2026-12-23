# SPDX-License-Identifier: MIT
"""Charging bays on the paved platform between the 10/11 and 12/13 wings."""

from math import pi
from random import Random

from huashan_lakeside import BASE
from huashan_ten import Parked, bike

# Clip 2 from the lake looking east. Stagger the west ends along the
# diagonal kerb and keep the full sightline to the stair clear.
FLOOR = BASE
PITCH = 3.52
ELEVEN = (-1049.36, 340.25, 3)
TWELVE = (-1072.0, 366.42, 5)
RIDGE_X, RIDGE_Y, BAYS = -1066.42, 359.55, 5
EAVE = 2.27
POST = "deddd4"
STEEL = "797b7a"
GOLD = "dab247"


def _sheet(s, west, east, y, side):
    """Shallow pitched sheets with folded ribs and a closed fascia."""
    width = east - west
    middle = (west + east) / 2
    peak = FLOOR + 2.68
    edge = FLOOR + 2.49
    outer = y + side * EAVE
    # The corrugations run down the slope. One mesh for the full roof
    # avoids coplanar strips and gaps between individual parking bays.
    folds = round(width / 0.18)
    section = [(west, 0)]
    for i in range(folds):
        for t, h in ((0.17, 0), (0.27, 0.029), (0.45, 0.029), (0.55, 0)):
            section.append((west + width * (i + t) / folds, h))
    section.append((east, 0))
    vertices = [
        (x, v, z + h) for x, h in section for v, z in ((y, peak), (outer, edge))
    ]
    faces = []
    for j in range(0, len(vertices) - 2, 2):
        face = (j, j + 2, j + 3, j + 1)
        faces.append(face if side == 1 else face[::-1])
    s.mesh(vertices, faces, "a75436")
    s.beam(
        (middle, y, peak - 0.035), (middle, outer, edge - 0.035), width, 0.064, "bb805a"
    )
    s.box((middle, outer, edge - 0.019), (width, 0.046, 0.104), "914733")
    for x in (west, east):
        s.beam((x, y, peak - 0.06), (x, outer, edge - 0.06), 0.063, 0.118, POST)
    for t in (0.1, 0.55, 0.96):
        z = peak + (edge - peak) * t - 0.093
        s.box((middle, y + side * EAVE * t, z), (width, 0.052, 0.069), STEEL)
    # Keep a rider below the eaves. A delivery truck must not enter the roof.
    s.barriers.append(((middle, (outer + y) / 2, edge + 0.018), (width, EAVE, 0.31), 0))


def _safety(s, x, y):
    """Green wheeled cylinder, hose and the red box at the end of each row."""

    def p(u, v, h):
        return x + u, y + v, FLOOR + h

    s.box(p(0, 0.186, 0.35), (0.316, 0.426, 0.59), "a12829")
    s.box(p(-0.162, 0.186, 0.35), (0.015, 0.374, 0.542), "cf3a32")
    for i, w in enumerate((0.215, 0.152, 0.173)):
        s.box(p(-0.171, 0.186, 0.526 - i * 0.045), (0.006, w, 0.021), "efdfc7")
    s.box(p(-0.037, -0.235, 0.096), (0.348, 0.352, 0.045), "9a3033")
    for sign in (-1, 1):
        s.beam(
            p(0.115, -0.237 + sign * 0.139, 0.087),
            p(0.172, -0.237 + sign * 0.139, 0.875),
            0.022,
            0.022,
            "bf3930",
        )
        wheel = Parked(s, x + 0.08, y - 0.237 + sign * 0.196, pi / 2, floor=FLOOR)
        wheel.spoke_wheel(0, 0.088, 0.041, detail=False)
    s.box(p(0.172, -0.237, 0.876), (0.029, 0.301, 0.029), "b83d34")
    for z, r, h, color in (
        (0.385, 0.147, 0.532, "087d67"),
        (0.669, 0.117, 0.043, "168570"),
        (0.72, 0.037, 0.082, STEEL),
        (0.779, 0.062, 0.043, "e3d1a8"),
    ):
        s.cylinder(p(-0.045, -0.237, z), r, h, color, 16)
    s.box(p(-0.191, -0.237, 0.41), (0.009, 0.089, 0.24), "c2d8cb")
    s.beam(p(-0.04, -0.29, 0.748), p(-0.107, -0.401, 0.696), 0.02, 0.02, "262931")
    s.beam(p(-0.107, -0.401, 0.696), p(-0.115, -0.394, 0.172), 0.02, 0.02, "262931")
    s.barriers.append((p(-0.01, 0, 0.443), (0.39, 0.85, 0.886), 0))


def _row(s, x, y, count, side, wall):
    span = PITCH * count
    center = x + span / 2
    steel = "5d5350" if wall else POST
    _sheet(s, x - 0.177, x + span + 0.177, y, side)
    for i in range(count + 1):
        u = x + i * PITCH
        # Wall brackets carry the lean-to. The free-standing rack has
        # paired steel uprights and a single spine down its centre.
        anchor = y + side * 0.136
        s.box((u, anchor, FLOOR + 1.29), (0.079, 0.086, 2.58), steel)
        s.box((u, anchor, FLOOR + 0.05), (0.183, 0.176, 0.1), STEEL)
        if wall:
            # The surveyed wall runs on a small angle to the marked spaces.
            masonry = 340.0 if side > 0 else 366.778 + 0.003 * (u + 1087.27)
            for h in (1.84, 2.48):
                s.box(
                    (u, masonry + side * 0.009, FLOOR + h), (0.178, 0.035, 0.206), steel
                )
                s.beam(
                    (u, masonry + side * 0.02, FLOOR + h),
                    (u, anchor, FLOOR + h),
                    0.065,
                    0.074,
                    steel,
                )
        s.beam(
            (u, y, FLOOR + 2.51),
            (u, y + side * 2.214, FLOOR + 2.326),
            0.069,
            0.083,
            steel,
        )
        s.beam(
            (u, anchor, FLOOR + 1.869),
            (u, y + side * 1.28, FLOOR + 2.397),
            0.057,
            0.061,
            steel,
        )
        if i not in (0, count):
            s.box((u, y + side * 1.08, FLOOR + 0.799), (0.036, 1.807, 1.54), "d4d7d5")
            s.box((u, y + side * 1.986, FLOOR + 0.799), (0.042, 0.022, 1.56), STEEL)
            s.barriers.append(
                ((u, y + side * 1.08, FLOOR + 0.8), (0.05, 1.824, 1.6), 0)
            )
    s.box((center, y + side * 0.178, FLOOR + 0.91), (span, 0.052, 0.073), "c0916f")
    s.barriers.append(
        ((center, y + side * 0.123, FLOOR + 1.275), (span + 0.09, 0.21, 2.55), 0)
    )
    for d in (0.302, 2.12):
        s.box((center, y + side * d, FLOOR + 0.005), (span, 0.054, 0.008), GOLD)
    for i in range(count * 4 + 1):
        s.box(
            (x + i * PITCH / 4, y + side * 1.211, FLOOR + 0.005),
            (0.041, 1.764, 0.008),
            GOLD,
        )
    rng = Random(round(100 * x) + side)
    colors = ("383b43", "e6e0cf", "872f35", "283140", "386c67", "737a80", "40404c")
    for i in range(count * 4):
        u = x + (i + 0.5) * PITCH / 4
        # Chargers on the continuous bar are present even at empty bays.
        s.box((u, y + side * 0.222, FLOOR + 0.96), (0.122, 0.064, 0.172), "ede8d7")
        s.box((u, y + side * 0.256, FLOOR + 0.949), (0.071, 0.008, 0.064), "404850")
        s.box((u, y + side * 0.256, FLOOR + 1.013), (0.037, 0.008, 0.012), "428e6b")
        if i > 2 and rng.random() < 0.34:
            continue
        yaw = (pi if side == 1 else 0) + rng.uniform(-0.101, 0.101)
        parked = Parked(s, u, y + side * rng.uniform(1.165, 1.294), yaw, floor=FLOOR)
        bike(
            parked,
            "ecdfc4" if wall and i == 0 else rng.choice(colors),
            private=True,
            slim=i % 3 == 2,
            detail=i < 5,
            covered=i % 7 == 0,
        )


def open_parking(s):
    # Clip 2 at 00:16. The first few marked bays nearest the road are empty.
    west, east, y = -1059.0, -1048.0, 349.42
    for v in (y - 1, y + 1):
        s.box(((west + east) / 2, v, FLOOR + 0.006), (east - west, 0.056, 0.009), GOLD)
    for u in (west, east):
        s.box((u, y, FLOOR + 0.006), (0.056, 1.95, 0.009), GOLD)
    for j, offset in enumerate((3.3, 4.28, 5.2, 7.55, 8.36, 9.61)):
        v = Parked(
            s,
            west + offset,
            y + (0.11 if j % 2 else -0.1),
            (0.05, -0.12, 0.08, -0.05, 0.12, 0.18)[j],
            floor=FLOOR,
        )
        bike(v, "42a5ce" if j in (1, 4) else "e8b323", detail=True)
        # Shared bikes use a separate parking layout. Only private bikes
        # already get a collider from bike() itself.
        s.barriers.append((v.at(0, 0, 0.509), (0.44, 1.398, 1.018), v.yaw))


def build(s):
    """Two wall canopies and the double-sided row share one tiled platform."""
    for (x, y, count), side in ((TWELVE, -1), (ELEVEN, 1)):
        _row(s, x, y, count, side, True)
        _safety(s, x - 0.31, y + side * 0.65)
    for sign in (-1, 1):
        _row(s, RIDGE_X, RIDGE_Y, BAYS, sign, False)
    span = BAYS * PITCH
    s.box(
        (RIDGE_X + span / 2, RIDGE_Y, FLOOR + 0.85),
        (span, 0.19, 1.4),
        "d5d7d5",
    )
    s.box(
        (RIDGE_X + span / 2, RIDGE_Y, FLOOR + 2.713),
        (span + 0.392, 0.151, 0.049),
        "8e492e",
    )
    _safety(s, RIDGE_X - 0.275, RIDGE_Y)
    open_parking(s)
