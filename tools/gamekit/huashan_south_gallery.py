# SPDX-License-Identifier: MIT
"""Exterior of No. 12 facing the charging court. Distances are in metres."""

from math import cos, sin

from huashan_basement import SILL

# South-west corner, column pitch and rotation of the original R74 wall.
# The two stair passages have their own glazing and slab ends.
WEST, SOUTH, ANGLE = -1087.269, 366.872, 0.003
PITCH, BAYS = 3.8384, 19
STAIRS = (6, 13)
UPPER = 6.59
MID = (SILL + UPPER) / 2
TILE, STRIPE = "f5f4ed", "acc1b7"


def _point(u, projection, h):
    return (
        WEST + u * cos(ANGLE) + projection * sin(ANGLE),
        SOUTH + u * sin(ANGLE) - projection * cos(ANGLE),
        h,
    )


def _box(s, u, width, back, face, bottom, top, colour):
    p = _point(u, (face + back) / 2, (bottom + top) / 2)
    s.box(p, (width, face - back, top - bottom), colour, ANGLE)


def _base(s):
    # Wrap the existing footing below the floor slab. The return of the
    # bank is lower at the west end. Keep the full buried toe there too.
    length = BAYS * PITCH
    _box(s, length / 2, length, -0.028, 0.095, -3.48, SILL - 0.01, "af6356")
    for i in range(BAYS + 1):
        a = max(0, i * PITCH - 0.205)
        b = min(length, i * PITCH + 0.205)
        _box(s, (a + b) / 2, b - a, -0.012, 0.206, -3.48, SILL - 0.01, TILE)


def _course(s, first, end):
    # The native white fascia bows out by 19 cm at alternate columns.
    # Follow its arcs, including a closed soffit and the glazed green band.
    def profile(t):
        bow = 1 - (t - 2 * round(t / 2)) ** 2
        return (
            _point(t * PITCH, 0.291 + 0.191 * bow, MID + h)
            for h in (-0.60, -0.40, -0.28, 0.0)
        )

    previous = None
    for j in range(first * 6, end * 6 + 1):
        t = j / 6
        row = [
            _point(t * PITCH, 0.012, MID - 0.60),
            *profile(t),
            _point(t * PITCH, 0.012, MID),
        ]
        if previous:
            for k, colour in enumerate(("e7e4db", TILE, STRIPE, TILE, TILE)):
                s.mesh(
                    [previous[k], row[k], row[k + 1], previous[k + 1]],
                    [(0, 1, 2, 3)],
                    colour,
                )
        if j in (first * 6, end * 6):
            face = (0, 5, 4, 1) if previous else (0, 1, 4, 5)
            s.mesh(row, [face], TILE)
        previous = row


def _window(s, i):
    # Match the 2.058 m openings below. The jambs reach back to the
    # varying brick face, with both sliding leaves in front of its crown.
    u = (i + 0.5) * PITCH
    sill, head = MID + 0.90, MID + 2.55
    rail = head - 0.38
    frame = "d5d6ce"
    _box(s, u, 2.058, 0.028, 0.308, sill, head, "777d78")
    _box(s, u, 2.186, 0.026, 0.424, sill - 0.066, sill, "ebe9e1")
    _box(s, u, 2.116, 0.026, 0.382, head, head + 0.045, TILE)
    _box(s, u, 2.058, 0.308, 0.356, sill, head, frame)
    # Recessed panes, narrow keeper rails and a separate transom above.
    for sign in (-1, 1):
        centre = u + sign * 0.493
        depth = 0.361 if sign < 0 else 0.379
        _box(s, centre, 0.974, 0.356, depth, sill + 0.04, rail - 0.02, "a4ada9")
        glass = ("67818b", "5d7781", "637c85")[(i + (sign > 0)) % 3]
        _box(s, centre, 0.916, depth, depth + 0.006, sill + 0.071, rail - 0.053, glass)
        _box(s, centre, 0.944, 0.356, 0.363, rail + 0.027, head - 0.046, "82979d")
        _box(
            s,
            u + sign * 0.017,
            0.025,
            depth,
            depth + 0.022,
            sill + 0.43,
            sill + 0.59,
            "555f60",
        )
    _box(s, u, 2.058, 0.356, 0.393, rail - 0.021, rail + 0.027, frame)


def build(s):
    """Fill the exposed south wall only. Keep the original interior and contacts."""
    _base(s)
    first = 0
    for end in (*STAIRS, BAYS):
        _course(s, first, end)
        for i in range(first, end):
            _window(s, i)
        first = end + 1
