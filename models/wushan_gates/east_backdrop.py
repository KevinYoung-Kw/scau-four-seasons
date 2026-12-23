# SPDX-License-Identifier: GPL-3.0-only
"""Housing estate opposite the east gate, for the optional backdrop only.

Silhouette, paired domes and lights from the 00:34–00:41 and 01:00–01:03
sightlines. Span, depth, reverse face and heraldic details are inferred.
Omit lettering and keep the estate separate from the university entrance.
"""

from math import cos, sin, pi, tau

from geometry import cycle


X, Y = 11.0, -36.0
ROSE, CAP, SHADE = "eb_rose", "eb_cap", "eb_shadow"
MARBLE, MILK, DOME = "eb_marble", "eb_ivory", "eb_roof"
IRON, GOLD, LAMP = "eb_iron", "glow_eb_gilt", "glow_eb_warm"
ESTATE = "OffsiteEstate"


def _box(g, mat, x, y, bottom, top, w, depth):
    g.box(ESTATE, mat, (x, y, (bottom+top)/2), (w, depth, top-bottom))


def _turn(g, mat, x, y, profile, n=12):
    """Lathe profiles are (z, radius) pairs, wound base to tip."""
    pts = [(x+r*u, y+r*v, z) for z, r in profile for u, v in cycle(n)]
    faces = [tuple(reversed(range(n))), tuple(range(len(pts)-n, len(pts)))]
    for j in range(0, len(pts)-n, n):
        for k in range(n):
            a, b = j+k, j+(k+1) % n
            faces.append((a, b, b+n, a+n))
    g.mesh(ESTATE, mat, pts, faces)


def _scroll(g, mat, x, y, z, points, width):
    # Trim in the facade plane, with its own depth.
    for (u, v), (s, t) in zip(points, points[1:]):
        g.beam(ESTATE, mat, (x+u, y, z+v), (x+s, y, z+t), width, width)


def _cartouche(g, x, y, z, scale):
    for d in (-1, 1):
        for h in (-1, 1):
            for curve in (
                ((0, 0.73), (0.18, 0.55), (0.32, 0.35), (0.38, 0.13), (0.38, 0)),
                ((0.27, 0.64), (0.46, 0.74), (0.58, 0.68), (0.5, 0.54)),
                ((0.34, 0.24), (0.49, 0.35), (0.51, 0.15)),
            ):
                points = [(u*d*scale, v*h*scale) for u, v in curve]
                _scroll(g, IRON, x, y, z, points, 0.063*scale)
    g.rod(ESTATE, GOLD, (x, y-0.045, z), (x, y+0.045, z), 0.112*scale, 10)


def _tower(g, x):
    # A passage between paired columns, moulded collars and a recessed frieze.
    for u in (-1.11, 1.11):
        for v in (-0.98, 0.98):
            a, b = x+u, Y+v
            _box(g, SHADE, a, b, 0, 0.33, 1.04, 1.04)
            _box(g, CAP, a, b, 0.33, 0.86, 0.94, 0.94)
            _turn(g, ROSE, a, b, [
                (0.86, 0.48), (1.01, 0.48), (1.07, 0.438), (1.10, 0.44),
                (1.15, 0.397), (3.86, 0.37), (3.9, 0.395), (4.08, 0.408),
                (4.14, 0.47), (4.22, 0.49), (4.26, 0.52),
            ], 20)
            _box(g, CAP, a, b, 4.26, 4.4, 1.07, 1.07)
    for mat, z0, z1, width in (
        (ROSE, 4.4, 4.89, 3.21), (SHADE, 4.89, 4.95, 3.23),
        (CAP, 4.95, 5.15, 3.47), (ROSE, 5.15, 5.36, 3.28),
        (SHADE, 5.36, 5.42, 3.21), (MARBLE, 5.42, 8.08, 3.08),
        (CAP, 8.08, 8.28, 3.32), (SHADE, 8.28, 8.35, 3.29),
        (ROSE, 8.35, 8.64, 3.2), (CAP, 8.64, 8.84, 3.46),
        (SHADE, 8.84, 8.93, 3.48), (ROSE, 8.93, 9.22, 3.27),
        (CAP, 9.22, 9.38, 3.54),
    ):
        _box(g, mat, x, Y, z0, z1, width, width)
    for s in (-1, 1):
        _box(g, MILK, x+s*1.137, Y+1.582, 5.42, 8.08, 0.25, 0.084)
        _box(g, MILK, x, Y+1.578, 6.695+s*1.17, 6.805+s*1.17, 2.03, 0.076)
        _box(g, CAP, x+s*1.536, Y, 5.42, 8.08, 0.108, 3.163)
    _cartouche(g, x, Y+1.60, 6.75, 1.34)
    for i in range(-6, 7):
        _box(g, MILK, x+i*0.24, Y+1.61, 8.385, 8.59, 0.148, 0.073)

    # Ribbed hemispherical roof on a round drum and the narrow lightning rod.
    _turn(g, SHADE, x, Y, [(9.38, 1.646), (9.49, 1.647), (9.53, 1.55)], 32)
    profile = [(9.53 + 1.37*sin(i*0.14), 1.55*cos(i*0.14)) for i in range(11)]
    _turn(g, DOME, x, Y, profile, 32)
    for u, v in cycle(12):
        for (z, r), (z1, r1) in zip(profile, profile[1:]):
            g.beam(ESTATE, MILK, (x+u*r, Y+v*r, z), (x+u*r1, Y+v*r1, z1), 0.045)
    _turn(g, IRON, x, Y, [
        (profile[-1][0], 0.4), (10.96, 0.4), (11.05, 0.18), (11.16, 0.158),
        (11.23, 0.242), (11.29, 0.143), (11.36, 0.056), (12.52, 0.016),
    ], 16)


def _arch(g, centre):
    # A shallow elliptical soffit, ribbed trim and recessed strip lights.
    half = 4.94
    n = 36
    curve = [(centre - half*cos(pi*i/n), 5.05 + 0.685*sin(pi*i/n)) for i in range(n+1)]
    for (a, z0), (b, z1) in zip(curve, curve[1:]):
        points = [(x, Y+v, z) for v in (-0.984, 0.984)
                  for x, z in ((a, z0), (b, z1), (b, 7.996), (a, 7.996))]
        g.mesh(ESTATE, MARBLE, points, [
            (0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (3, 2, 6, 7)
        ])
        for mat, y, z, width in (
            (CAP, 1.015, 0.074, 0.145), (SHADE, 1.063, 0.196, 0.083),
            (MILK, 1.022, 0.285, 0.108), (LAMP, 0.744, -0.036, 0.098),
        ):
            g.beam(ESTATE, mat, (a, Y+y, z0+z), (b, Y+y, z1+z), width)
    for i in range(29):
        x = centre+(i-14)*0.335
        if i in (0, 7, 14, 21, 28):
            _box(g, MILK, x, Y+0.742, 8.29, 8.976, 0.229, 0.293)
        else:
            _turn(g, MARBLE, x, Y+0.742, [
                (8.29, 0.091), (8.365, 0.091), (8.412, 0.049), (8.58, 0.098),
                (8.83, 0.045), (8.91, 0.083), (8.976, 0.085),
            ], 8)


def _crest(g):
    # Warm, abstract gilded relief. No invented lettering or campus identity.
    front = Y+1.086
    for s in (-1, 1):
        for i in range(5):
            x = X + s*(0.39+i*0.736)
            rise = 0.033*i
            _scroll(g, GOLD, x, front, 6.77+rise, [
                (-0.34, 0), (0, 0.315), (0.34, 0), (0, -0.315), (-0.34, 0),
            ], 0.065)
            g.rod(ESTATE, GOLD, (x, front-0.126, 6.77+rise), (x, front+0.05, 6.77+rise), 0.109, 8)
        _box(g, GOLD, X+s*1.99, Y+1.021, 6.236, 6.312, 3.86, 0.154)
        _cartouche(g, X+s*7.518, Y+1.009, 6.984, 0.893)


def build(g):
    """Independent context geometry for the fourth collection only."""
    for name, colour in (
        (ROSE, "#a17d72"), (CAP, "#b8a296"), (SHADE, "#796663"), (MARBLE, "#e1d9cd"),
        (MILK, "#f2e9df"), (DOME, "#d4d1cb"), ("eb_paving", "#9e9691"),
        ("eb_plaster", "#a4adac"),
    ):
        g.material(name, colour, 0.66)
    g.material(IRON, "#413636", 0.34, 0.53)
    g.material(GOLD, "#ffb53f", 0.31, 0.29)
    g.material(LAMP, "#fff1b9", 0.28)
    _box(g, "eb_paving", X, -38.60, -0.12, 0.129, 34, 5.8)
    # Central stone support and upper panel between the two arches.
    for mat, bottom, top, width, depth in (
        (SHADE, 0, 0.374, 2.48, 2.5), (CAP, 0.374, 0.596, 2.436, 2.42),
        (ROSE, 0.596, 4.58, 2.154, 2.086), (CAP, 4.58, 4.73, 2.377, 2.13),
        (ROSE, 4.73, 4.944, 2.504, 2.236), (SHADE, 4.944, 5.05, 2.662, 2.346),
        (MARBLE, 5.05, 7.996, 2.18, 1.968), (SHADE, 7.996, 8.089, 21.94, 2.18),
        (CAP, 8.089, 8.29, 21.7, 2.314),
    ):
        _box(g, mat, X, Y, bottom, top, width, depth)
    _box(g, CAP, X, Y+0.742, 8.976, 9.094, 21.78, 0.327)
    _box(g, MARBLE, X, Y+0.742, 8.29, 8.976, 2.18, 0.262)
    _box(g, MILK, X, Y+1.022, 6.09, 7.56, 8.59, 0.076)
    _crest(g)
    for s in (-1, 1):
        _tower(g, X+s*12.51)
        _arch(g, X+s*6.03)
        # Short wall returns meet the street boundary at x=-6 and x=28.
        edge = X+s*15.874
        _box(g, "eb_plaster", edge, Y, 0, 2.12, 2.252, 0.242)
        _box(g, ROSE, edge, Y, 2.12, 2.24, 2.252, 0.328)
        _box(g, IRON, X+s*14.38, Y, 0.13, 2.52, 0.036, 0.036)
        for t in (0.354, 1.96, 2.34):
            _box(g, IRON, X+s*14.126, Y, t, t+0.044, 1.25, 0.051)
        for i in range(7):
            _box(g, IRON, X+s*(13.59+i*0.173), Y, 0.216, 2.49, 0.023, 0.023)
            _turn(g, GOLD, X+s*(13.59+i*0.173), Y, [(2.49, 0.044), (2.588, 0.004)], 6)
