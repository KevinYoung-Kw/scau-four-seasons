# SPDX-License-Identifier: GPL-3.0-only
"""Surrounding hardscape in local metres. x goes right, y into campus."""

import math, random
from math import sin, cos, pi, tau


def palette(g):
    for key, c in {
        "paint_cream": "#f4efe1",
        "paint_ochre": "#e4ae44",
        "paint_red": "#bc4537",
        "stainless": "#939b9c",
        "frost": "#e7e8dd",
        "lamp_silver": "#dadbd3",
        "paint_yellow": "#ffc744",
        "lamp_base": "#727b79",
        "warmgrey": "#a69c8e",
        "paver_joint": "#766f67",
        "paver_rose": "#b86a5b",
        "paver_yellow": "#d1ae70",
        "paver_cream": "#d6ccbc",
        "paver_gray": "#bdbbbb",
        "paver_red": "#bb7469",
        "paver_dark": "#98999a",
        "paver_cool": "#aaa69f",
        "paver_white": "#ddd6ce",
        "paver_ochre": "#bc9a71",
        "glow_lamp": "#fff0bf",
        "road_tar": "#545251",
        "tile_keep": "#c8c3af",
        "fascia": "#d7d2c3",
        "facade_cool": "#d6dddb",
        "facade_blue": "#548ca5",
        "facade_accent": "#286799",
        "facade_warm": "#c5885d",
        "facade_shadow": "#625952",
        "glass_site": "#445b66",
        "facade_beige": "#bdac97",
        "curtain": "#839996",
        "concrete": "#bab9b4",
        "glow_office": "#897865",
        "carpark": "#a8a095",
        "vase": "#a3614a",
        "green_enamel": "#24735b",
    }.items():
        g.material(
            key,
            c,
            0.27 if key in ("stainless", "glass_site") else 0.66,
            0.55 if key in ("lamp_silver", "stainless", "glass_site") else 0.02,
        )


def rect(g, mat, x, y, X, Y, z=0, d=0.01, name="Hardscape"):
    g.box(name, mat, ((x + X) * 0.5, (y + Y) * 0.5, z - d * 0.5), (abs(X - x), abs(Y - y), d))


def quad(g, name, mat, x, y, X, Y, z):
    g.mesh(name, mat, [(x, y, z), (X, y, z), (X, Y, z), (x, Y, z)], [(0, 1, 2, 3)])


def pole(g, mat, x, y, a, b, r, cat="StreetLights", n=12):
    g.rod(cat, mat, (x, y, a), (x, y, b), r, n)


def lamp(g, x, y, double=True):
    z = 0.13
    for a, b, r, m in [
        (0, 0.13, 0.18, "lamp_base"),
        (0.13, 0.32, 0.136, "lamp_silver"),
        (0.32, 1.03, 0.096, "lamp_silver"),
        (1.03, 7, 0.072, "lamp_silver"),
        (0.92, 0.97, 0.105, "lamp_base"),
        (6.95, 7.38, 0.058, "lamp_silver"),
    ]:
        pole(g, m, x, y, z + a, z + b, r)
    for s in (-1, 1) if double else ((1,) if x < 0 else (-1,)):
        g.beam("StreetLights", "lamp_silver", (x, y, 7.13), (x + s * 1.94, y, 7.68), 0.090, 0.096)
        g.beam("StreetLights", "frost", (x + s * 1.46, y, 7.51), (x + s * 2.25, y, 7.73), 0.255, 0.102)
        g.beam(
            "StreetLights", "glow_lamp", (x + s * 1.53, y, 7.445), (x + s * 2.19, y, 7.63), 0.2, 0.047
        )
    if double:

        def pt(i):
            return (x + 0.44 * cos(tau * i / 24), y, 6.81 + 0.21 * sin(tau * i / 24))

        for i in range(24):
            g.rod("StreetLights", "lamp_silver", pt(i), pt(i + 1), 0.024, 6)


def grate(g, x, y):
    rect(g, "metal", x - 0.23, y - 0.31, x + 0.23, y + 0.31, 0.008, 0.009, "Drain")
    for t in range(9):
        rect(
            g,
            "shadow",
            x - 0.17,
            y - 0.27 + t * 0.063,
            x + 0.17,
            y - 0.235 + t * 0.063,
            0.011,
            0.003,
            "Drain",
        )


def curb(g, x, a, b):
    n = math.ceil((b - a) / 1.05)
    for j in range(n):
        y = a + j * (b - a) / n
        rect(
            g,
            ("granite", "concrete", "concrete", "concrete")[j % 4],
            x - 0.093,
            y,
            x + 0.093,
            y + (b - a) / n - 0.008,
            0.137,
            0.175,
            "Kerbstones",
        )


def bollard(g, x, y, h=0.72, z=0.13):
    for d, D, r, c in [
        (0, 0.065, 0.102, "lamp_base"),
        (0.065, h - 0.085, 0.077, "stainless"),
        (h - 0.085, h - 0.013, 0.081, "frost"),
        (h - 0.013, h, 0.081, "metal"),
        (h - 0.21, h - 0.176, 0.078, "paint_yellow"),
    ]:
        pole(g, c, x, y, z + d, z + D, r, "Bollards")


def crossing(g, x, y, span=9, length=3.4):
    for i in range(10):
        q = x + span * (i + 0.1) / 10 - span / 2
        rect(g, "paint_cream", q, y, q + 0.435, y + length, 0.008, 0.006, "Crosswalk")


def paving(g, x, y, X, Y, mode):
    rect(g, "paver_joint", x, y, X, Y, 0.124, 0.152, "Subbase")
    rx, ry = {"main": (0.6, 0.36), "west": (0.78, 0.38), "path": (0.45, 0.45)}[mode]
    nx, ny = round((X - x) / rx), round((Y - y) / ry)
    dx, dy = (X - x) / nx, (Y - y) / ny
    for j in range(ny):
        for i in range(nx):
            l = x + i * dx
            b = y + j * dy
            m = "paver_gray" if (i * 3 + j * 5 + i * j) % 10 < 3 else "paver_white"
            if mode == "west":
                m = ("paver_cool", "paver_dark", "paver_gray", "paver_gray", "paver_cool")[
                    (i + 3 * j + i * j) % 5
                ]
            elif mode == "path" and i == min(nx - 1, 3):
                m = "paver_yellow"
                for k in range(4):
                    cx = l + (0.2 + k * 0.2) * dx
                    rect(
                        g,
                        "paver_yellow",
                        cx - 0.015,
                        b + 0.028,
                        cx + 0.015,
                        b + dy - 0.028,
                        0.135,
                        0.006,
                        "Tactile",
                    )
            # Raised granite with a 2 mm chamfer where it is seen close up.
            if -11 < l < 18 and -10 < b < 22:
                top = 0.130 + 0.00095 * sin(i * 86 + j * 11)
                xy = [
                    (l + 0.002, b + 0.002),
                    (l + dx - 0.002, b + 0.002),
                    (l + dx - 0.002, b + dy - 0.002),
                    (l + 0.002, b + dy - 0.002),
                ]
                v = [(x, y, 0.1239) for x, y in xy] + [(x, y, top - 0.002) for x, y in xy]
                v.extend(
                    (x + (0.002 if a in (0, 3) else -0.002), y + (0.002 if a < 2 else -0.002), top)
                    for a, (x, y) in enumerate(xy)
                )
                f = [(8, 9, 10, 11)]
                for k in range(4):
                    t = (k + 1) % 4
                    f.extend(((k, t, t + 4, k + 4), (k + 4, t + 4, t + 8, k + 8)))
                g.mesh("Paving", m, v, f)
            else:
                quad(g, "Paving", m, l + 0.003, b + 0.003, l + dx - 0.003, b + dy - 0.003, 0.13)


def roadway(g, s, e, east=True):
    rect(g, "asphalt", -4.5, s, 4.5, e, 0, 0.19, "CampusRoad")
    if east:
        from east_verge import margin
        margin(g)
    else:
        for sign in (-1, 1):
            x = 4.5 * sign
            curb(g, x, s, e)
            xx = x - 0.34 * sign
            rect(g, "paint_ochre", xx - 0.052, s, xx + 0.052, e, 0.005, 0.006, "RoadLines")
            for k in range(5):
                grate(g, x - 0.214 * sign, s + 2.55 + k * 9.60)
    if east:
        # Straight-ahead paint on the two approaches, centred between the
        # yellow lines. The outside tip is visible in the campus overview.
        # The reverse approach and exact offsets are inferred. Leave the
        # service cover on the outbound side clear of the paint.
        white = g.material("e_arrow_white", "#fbfbf6", 0.69)
        outline = [
            (-0.098, -1.98),
            (0.098, -1.98),
            (0.098, 0.60),
            (0.456, 0.294),
            (0, 2.04),
            (-0.456, 0.294),
            (-0.098, 0.60),
        ]
        for name, sign, y in [("Inbound", 1, -4.99), ("Outbound", -1, 6.68)]:
            g.poly(
                "RoadArrow" + name,
                white,
                [(sign * (2.11 + dx), y + sign * dy) for dx, dy in outline],
                -0.001,
                0.0055,
            )
    else:
        for j in range(1, 13):
            rect(g, "paint_cream", -0.064, s + j * 4, 0.064, s + j * 4 + 2.4, 0.004, 0.005, "RoadLines")
    for y in [12, 24, 36]:
        pole(g, "road_tar", 1.5, y, 0.0003, 0.007, 0.32, "Manholes", 24)
        pole(g, "lamp_base", 1.5, y, 0.007, 0.008, 0.282, "Manholes", 24)
        for t in range(5):
            rect(
                g,
                "metal",
                1.31,
                y - 0.14 + 0.065 * t,
                1.69,
                y - 0.123 + 0.065 * t,
                0.009,
                0.003,
                "Manholes",
            )


def avenue(g):
    rect(g, "asphalt", -86, -31, 135, -10, 0, 0.17, "HuijingRoad")
    for y in [-29.7, -21.56, -21.31, -11.25]:
        rect(g, "paint_ochre", -86, y, 132, y + 0.118, 0.006, 0.005, "HuijingRoad")
    for x in range(-60, 75, 7):
        for y in (-16, -25.4):
            rect(g, "paint_cream", x, y, x + 3.4, y + 0.13, 0.006, 0.005, "HuijingRoad")
    for j in range(22):
        rect(
            g,
            "paint_cream",
            -8.6,
            -30.52 + 0.927 * j,
            -4.94,
            -30.09 + 0.927 * j,
            0.009,
            0.005,
            "HuijingRoad",
        )
    rect(g, "paver_cool", -86, -35.7, 135, -31, 0.129, 0.154, "HuijingRoad")
    rect(g, "warmgrey", -86, -31.24, 135, -31, 0.137, 0.18, "HuijingRoad")


def road_detail(g, east):
    # Slotted iron access covers, recessed rings and socket holes.
    cast = g.material("iron_cast", "#3c3e3b", 0.72, 0.46)
    lip = g.material("iron_ridges", "#626361", 0.50, 0.46)
    coords = [(-2.07, -5.72), (3.51, -15.35)] if east else [(-3.1, -9.64), (7.94, -11.24)]
    for x, y in coords:
        for m, r, z in [
            ("road_tar", 0.377, 0.002),
            (cast, 0.349, 0.004),
            (lip, 0.329, 0.007),
            ("shadow", 0.313, 0.008),
            (cast, 0.304, 0.009),
            (lip, 0.109, 0.011),
            (cast, 0.09, 0.012),
        ]:
            pole(g, m, x, y, z - 0.0026, z, r, "AccessCover", 64)
        for i in range(36):
            a = tau * i / 36
            for j in range(4):
                r = 0.132 + 0.046 * j
                g.box(
                    "AccessCover",
                    lip,
                    (x + r * cos(a), y + r * sin(a), 0.010),
                    (0.023, 0.009, 0.004),
                    a + 0.61 * (-1 if j % 2 else 1),
                )
        for sign in (-1, 1):
            pole(g, "shadow", x + 0.248 * sign, y, 0.010, 0.014, 0.017, "AccessCover", 12)
    # Sparse, wind-blown leaf litter along kerbs and in the shade of trees.
    rnd = random.Random(923)
    leaves = [
        g.material("litter_" + str(i), c, 0.76)
        for i, c in enumerate(("#865930", "#a67e32", "#6a6027", "#806b3d"))
    ]
    for i in range(240 if east else 360):
        x = (4.37 - rnd.random() ** 3 * 0.89) * rnd.choice((-1, 1))
        y = rnd.uniform(-9.8 if east else -4.82, 23.6)
        z = 0.013
        if i % 2 == 0:
            x = rnd.uniform(5, 16) if i % 4 == 0 else rnd.uniform(-8.33, -4.77)
            y = rnd.uniform(-4.84, 4.2) if not east else rnd.uniform(-7.8, 15)
            z = 0.136
        a = rnd.uniform(0, tau)
        dx, dy = cos(a), sin(a)
        l = rnd.uniform(0.032, 0.069)
        w = rnd.uniform(0.012, 0.026)
        g.mesh(
            "FallenLeaves",
            rnd.choice(leaves),
            [
                (x - l * dx, y - l * dy, z + 0.003),
                (x + dy * w, y - dx * w, z + 0.005),
                (x + l * dx, y + l * dy, z + 0.013),
                (x - dy * w, y + dx * w, z + 0.005),
                (x, y, z),
            ],
            [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)],
        )


def east_paving(g):
    palette(g)
    rect(g, "grass", -140, -95, 190, 139, -0.11, 0.53)
    roadway(g, -10.0, 58.65)
    road_detail(g, True)
    avenue(g)
    from east_paving import plaza

    plaza(g)
    from east_verge import islands, plaza as fittings
    from east_parking import parking
    parking(g)
    fittings(g)
    islands(g)
    rect(g, "paver_cream", 4.59, 24, 36.5, 58.65, 0.125, 0.155)
    rect(g, "asphalt", -110, 58.65, 126, 65.5, 0.001, 0.14)
    rect(g, "grass", 36.5, -9.9, 132, 58.65, 0.098, 0.155)
    rect(g, "paver_gray", 36.5, 26, 97.2, 40, .125, .155)
    rect(g, "warmgrey", 17, -10, 65, -9.68, 1.82, 1.88, "OuterWall")
    for i in range(12):
        x = 18 + i * 4.0
        rect(g, "concrete", x - 0.21, -10.08, x + 0.21, -9.61, 2.07, 2.08, "OuterWall")


def office(g, x, y, w, d, floors, bays, scheme=0, angle=0, level=3.20):
    # Setback silhouettes for campus context, not individually surveyed buildings.
    co, si = cos(angle), sin(angle)

    def block(col, u, v, h, W, D, H):
        g.box("Backdrop", col, (x + co * u - si * v, y + si * u + co * v, h), (W, D, H), angle)

    h = level * floors
    base, band = [
        ("facade_cool", "facade_blue"),
        ("facade_warm", "facade_shadow"),
        ("facade_beige", "facade_shadow"),
        ("fascia", "green_enamel"),
    ][scheme]
    block(base, 0, 0, h / 2 - 0.18, w, d, h + 0.36)
    block("frost", 0, 0, h + 0.14, w + 0.2, d + 0.2, 0.27)
    block(base, -w * 0.21, 0.04 * d, h + 0.85, 5, 4.2, 1.59)
    step = (w - 1.32) / bays
    for j in range(floors):
        z = j * level + level * 0.55
        block("fascia", 0, -d / 2 - 0.05, z - 1.40, w + 0.12, 0.26, 0.105)
        for k in range(bays):
            u = -w * 0.5 + 0.66 + (k + 0.5) * step
            if scheme == 0 and (k + j) % 3 != 0:
                block(
                    band if (k + j) % 3 == 1 else "facade_accent",
                    u,
                    -d * 0.5 - 0.046,
                    z + level * 0.335,
                    step - 0.04,
                    0.14,
                    level * 0.43,
                )
            block("lamp_base", u, -d / 2 - 0.083, z, step * 0.76, 0.15, level * 0.55)
            block(
                "glow_office"
                if ((k + 1) * 131 + 17 * j + j * k * 19) % 19 < 3
                else ("glass_site" if (k * j + k) % 7 else "curtain"),
                u,
                -d / 2 - 0.17,
                z,
                step * 0.73,
                0.04,
                level * 0.50,
            )
            block("fascia", u, -d / 2 - 0.196, z - level * 0.263, step * 0.8, 0.246, 0.051)
            if (j * k + 3 * k + 5 * j) % 7 == 2:
                block("curtain", u, -d / 2 - 0.195, z + 0.25, step * 0.725, 0.014, level * 0.30)
            block("frost", u, -d / 2 - 0.2, z + 0.42, step * 0.73, 0.034, 0.044)
            for off in [-0.134, 0.134]:
                block("frost", u + step * off, -d / 2 - 0.21, z, 0.055, 0.046, level * 0.5)
            if scheme in (0, 3) and k % 2 == 0:
                block("concrete", u + 0.71, -d * 0.5 - 0.28, z - 1.1, 0.89, 0.5, 0.51)
                block("lamp_base", u + 0.67, -d * 0.5 - 0.54, z - 1.1, 0.51, 0.03, 0.42)
                if scheme == 3:
                    for q in range(8):
                        block(
                            "stainless",
                            u + 0.67,
                            -d * 0.5 - 0.562,
                            z - 1.285 + 0.052 * q,
                            0.519,
                            0.024,
                            0.015,
                        )
                    for side in (-1, 1):
                        block(
                            "stainless",
                            u + 0.71 + 0.305 * side,
                            -d * 0.5 - 0.27,
                            z - 1.389,
                            0.057,
                            0.57,
                            0.065,
                        )
        for s in (-1, 1):
            block("glass_site", s * (w / 2 + 0.014), 0.02, z, 0.05, d * 0.46, 1.5)
            block("fascia", s * (w / 2 + 0.05), 0, z, 0.18, 1, 1.8)
    if scheme == 1:
        block("lamp_base", -0.425 * w, -d * 0.5 - 0.24, h * 0.5, w * 0.108, 0.55, h + 0.6)
        block("facade_shadow", 0, -d * 0.5 - 1.2, 3.75, w * 0.34, 2.5, 0.27)
        for i in [-1, 1]:
            block("concrete", i * w * 0.15, -d * 0.5 - 2.23, 1.83, 0.36, 0.36, 3.66)
    if scheme == 2:
        for k in range(0, bays, 3):
            block("facade_beige", -w / 2 + step * k, -d / 2 - 0.2, h / 2, 0.55, 0.72, h + 0.88)


def backdrop_e(g):
    palette(g)
    # Rough visible masses aligned to the dormitory rows, not replacement meshes for those blocks.
    for i in range(3):
        office(g, -37.0, 83 + i * 35, 53, 22, 7, 16, 0)
        office(g, 77, 83 + i * 35, 36, 21, 6, 12, 0)
    from east_backdrop import build
    build(g)
    for i, x in enumerate([-69, -28, 11, 52, 93]):
        office(g, x, -67 + (i % 2) * 4, 33, 21, 16 + i % 3, 10, 2, pi)
    for x in [-36, -26, -16, 28, 38, 48]:
        pole(g, "granite", x, -36, 0, 2, 0.19, "GardenWall")
        g.box("GardenWall", "stone", (x + 5, -36, 0.72), (10, 0.38, 1.77))


def west_paving(g):
    palette(g)
    road_detail(g, False)
    # Single slim lantern and flush slotted covers visible in the plaza photos.
    lx, ly = 5.04, -3.784
    for material, a, b, r in [
        ("concrete", 0.126, 0.185, 0.138),
        ("lamp_silver", 0.183, 0.412, 0.072),
        ("lamp_silver", 0.403, 5.944, 0.039),
        ("stainless", 5.941, 6.01, 0.095),
        ("glow_lamp", 5.989, 6.158, 0.127),
        ("frost", 6.15, 6.208, 0.149),
    ]:
        pole(g, material, lx, ly, a, b, r, "PlazaLight", 24)
    for x, y in [(7.34, -2.23), (12.38, -1.96), (-5.25, -1.88)]:
        rect(g, "metal", x - 0.29, y - 0.217, x + 0.29, y + 0.217, 0.134, 0.011, "PlazaDrain")
        rect(g, "stainless", x - 0.269, y - 0.193, x + 0.269, y + 0.193, 0.136, 0.004, "PlazaDrain")
        for row in range(5):
            for col in range(13):
                xx = x + (col - 6) * 0.04
                yy = y + (row - 2) * 0.07
                rect(
                    g,
                    "shadow",
                    xx - 0.011,
                    yy - 0.027,
                    xx + 0.011,
                    yy + 0.027,
                    0.137,
                    0.002,
                    "PlazaDrain",
                )
    # Steel separator by the bicycle bays. Keep gate openings clear.
    for j in range(5):
        y = 4.97 + j * 0.771
        g.box("BikeRail", "lamp_base", (5.563, y, 0.67), (0.069, 0.069, 1.07))
        g.box("BikeRail", "paint_ochre", (5.563, y, 1.157), (0.076, 0.076, 0.056))
        g.box("BikeRail", "lamp_base", (5.563, y, 0.154), (0.184, 0.184, 0.045))
        if j == 4:
            break
        for k in range(1, 7):
            g.box("BikeRail", "lamp_base", (5.563, y + k * 0.11, 0.718), (0.022, 0.022, 0.751))
        for z in (0.34, 1.1):
            g.box("BikeRail", "lamp_base", (5.563, y + 0.38, z), (0.048, 0.766, 0.045))
    rect(g, "grass", -145, -85, 145, 145, -0.118, 0.51)
    roadway(g, -4.95, 79.0, False)
    rect(g, "asphalt", -88, -27, 115, -4.95, 0, 0.18, "WestApproach")
    for y in (-21, -12.6, -12.9):
        rect(g, "paint_ochre", -72, y, 74, y + 0.117, 0.006, 0.006, "WestApproach")
    crossing(g, 0.0, -5.0, 9.0, 2.82)
    for y in (24, 46.5):
        crossing(g, 0, y, 9.0, 2.64)
    for x, s in [(-1.64, -1), (2.06, 1)]:
        g.poly(
            "RoadArrows",
            "paint_cream",
            [
                (x + u * s, 3.66 + d * s)
                for u, d in [
                    (-0.077, -1.48),
                    (0.077, -1.48),
                    (0.077, 0.34),
                    (0.35, 0.18),
                    (0, 1.43),
                    (-0.35, 0.18),
                    (-0.077, 0.34),
                ]
            ],
            0.002,
            0.006,
        )
    paving(g, -13, -4.95, -4.5, 4.25, "west")
    paving(g, 4.5, -4.95, 21.05, 4.25, "west")
    paving(g, 4.5, 4.25, 8.45, 39, "path")
    paving(g, -8.45, 4.25, -4.5, 39, "path")
    for s in (-1, 1):
        rect(g, "paver_cool", s * 4.5, 39, s * 8.3, 79, 0.13, 0.185)
        rect(g, "grass", s * 8.45, 4.25, s * 49, 85, 0.115, 0.39)
        for y in (5.55, 19.8, 34.8, 49.8, 64.8):
            lamp(g, s * 4.93, y, 5.5 < y < 6 and s > 0)
        for y in (1.15, 2.65, 4.15, 5.65, 7.15, 8.65):
            bollard(g, s * 4.66, y, 0.68)
        for y in (1.15, 2.65, 4.15, 5.65, 7.15):
            g.beam("LowRail", "metal", (4.66 * s, y, 0.59), (4.66 * s, y + 1.5, 0.59), 0.038, 0.041)
    # Narrow brick cycle lane inside the campus.
    rect(g, "paver_rose", -4.22, 7, -3.17, 65, 0.003, 0.004, "BikeLane")
    rect(g, "paint_cream", -3.18, 7, -3.09, 65, 0.005, 0.005, "BikeLane")
    for s in (-1, 1):
        ty = 14.25 if s == -1 else 12.35
        x = 6.41 * s
        for mat, z, w, d, h in [
            ("lamp_base", 0.26, 1.64, 2.25, 0.25),
            ("stainless", 0.67, 1.55, 2.18, 0.64),
            ("glass_site", 1.635, 1.48, 2.07, 1.35),
            ("stainless", 2.364, 1.61, 2.22, 0.155),
            ("lamp_silver", 2.58, 2.4, 3.12, 0.31),
            ("metal", 2.76, 2.45, 3.16, 0.057),
        ]:
            g.box("EntryBooths", mat, (x, ty, z), (w, d, h))
        for dx in (-0.726, 0, 0.726):
            for dy in (-1.039, 1.039):
                g.box("EntryBooths", "lamp_base", (x + dx, ty + dy, 1.65), (0.066, 0.065, 1.39))
        for dx in (-0.751, 0.751):
            g.box("EntryBooths", "stainless", (x + dx, ty, 1.68), (0.06, 0.073, 1.39))
        for k in range(4):
            q = x + s * (k - 1.5) * 0.85
            g.box("Pedestrian", "stainless", (q, ty - 2.43, 0.64), (0.166, 1.15, 1.02))
            g.box("Pedestrian", "glass_site", (q, ty - 2.43, 1.19), (0.17, 1.16, 0.14))
            pole(g, "metal", q, ty - 2.8, 1.19, 1.54, 0.026, "Pedestrian")
            g.box("Pedestrian", "black", (q, ty - 2.8, 1.59), (0.14, 0.1, 0.23))
    for x in (-3.95, 0.0, 3.95):
        g.box("Traffic", "granite", (x, 16, 0.096), (0.45, 2.55, 0.19))
        g.box("Traffic", "green_enamel", (x, 16.06, 0.78), (0.36, 0.4, 1.18))
        g.box("Traffic", "lamp_silver", (x, 16.06, 1.35), (0.4, 0.43, 0.075))
    for s in (-1, 1):
        g.box("Traffic", "paint_cream", (s * 2.04, 15.83, 1.18), (3.68, 0.108, 0.119))
        for j in range(7):
            g.box("Traffic", "paint_red", (s * (0.34 + j * 0.51), 15.83, 1.18), (0.26, 0.112, 0.121))
        for j in range(4):
            x = s * (0.38 + j * 0.24)
            pole(g, "stainless", x, 16.49, 0, 0.89, 0.061, "Traffic")
    rect(g, "stone", -8.8, 3.4, -8.45, 57, 1.12, 1.22, "Retaining")
    rect(g, "stair", -8.87, 3.4, -8.39, 57, 1.18, 0.093, "Retaining")
    rect(g, "grass", -25, 3.4, -8.79, 57, 1.06, 1.2, "Retaining")
    for j in range(8):
        y = 4.15 + 4.5 * j
        g.box("Retaining", "granite", (-8.54, y, 0.55), (0.23, 0.23, 1.27))


def backdrop_w(g):
    palette(g)
    office(g, -21, 17.2, 38, 15, 4, 12, 3, pi / 2)
    office(g, -19, 53, 31, 12, 5, 11, 3, pi / 2)
    office(g, 26, 58, 37, 14, 5, 13, 0, -pi / 2)
    office(g, 18, 90, 27, 14, 5, 9, 1)
    office(g, -16, 91, 36, 14, 4, 11, 3)
    rect(g, "asphalt", -48, 79.0, 81, 86.8, 0, 0.23, "WestRoad")
