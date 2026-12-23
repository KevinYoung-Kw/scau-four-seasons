# SPDX-License-Identifier: GPL-3.0-only
"""Hui jing north / East entrance. Local metres, looking into campus along +Y.

Reference: the 2022 SCAU campus introduction and 2026 GDIC arrival guide.
Sizes and hidden faces are inferred. The domed gateway across the road serves
the housing estate. It appears only in the independent background group.
"""

from math import cos, sin, pi, hypot, atan2
from random import Random


def build(g):
    from access_booth import add_door
    from access_lanes import add_lanes
    from access_rack import add_rack
    from access_drive import add_drive

    g.joints = {}
    rng = Random(896215)
    m, box, rod, beam, poly = g.material, g.box, g.rod, g.beam, g.poly
    # Units in metres. Vehicle lanes end at +/-4.50. Raised plaza at +0.13.
    X, Y, R, BACK = 10.26, -1.17, 2.52, 3.65
    PAD = 0.13
    L, H = X - R, X + R
    C = "Booth"
    F = "Facade"
    W = "Windows"
    P = "Parapet"
    A = "Canopies"
    tiles = [
        m("e_ceramic" + str(i), c, 0.29, 0.015)
        for i, c in enumerate(("#e9e6db", "#e5e4dd", "#e3dfd5", "#ece9df"))
    ]
    grout = m("e_grout", "#aba69e", 0.79)
    base = m("e_kick", "#726e65", 0.61)
    silk = m("e_silk", "#efece4", 0.54)
    rim = m("e_rim", "#c5bcae", 0.48)
    alu = m("e_alu", "#b9c2bf", 0.32, 0.65)
    steel = m("e_steel", "#a4afb5", 0.26, 0.78)
    frame = m("e_sash", "#4b5454", 0.28, 0.56)
    gasket = m("e_rubber", "#212829", 0.58)
    blue = m("glass_e_blue", "#32658f", 0.224, 0.31)
    cap = m("e_blue_edge", "#32617a", 0.26, 0.46)
    panel = m("e_white_steel", "#edf0ea", 0.35, 0.19)
    curtain = [
        m("glass_e_pane" + str(i), c, 0.17, 0.30)
        for i, c in enumerate(("#233f44", "#294649", "#26444b", "#36585b"))
    ]
    m("e_reflector", "#c72e22", 0.32, 0.13)
    m("e_amber", "#eead33", 0.40, 0.12)
    green = m("e_teal", "#048a73", 0.28, 0.2)
    m("glass_e_screen", "#0d282c", 0.17, 0.21)
    lamp = m("glow_e_opal", "#ffebbf", 0.25, 0.08)
    m("glow_e_go", "#49c399", 0.26)
    m("glow_e_stop", "#ee3d31", 0.26)

    def arc(r, angle):
        return X + r * cos(angle), Y + r * sin(angle)

    def plan(delta=0, n=72):
        return [arc(R + delta, -pi + pi * i / n) for i in range(n + 1)] + [
            (H + delta, BACK + delta),
            (L - delta, BACK + delta),
        ]

    def band(part, material, r0, r1, lo, hi, a0=-pi, a1=0, n=72):
        # Each section is a convex solid, even for tiny segments of the nose.
        for j in range(n):
            aa, bb = [a0 + (a1 - a0) * k / n for k in (j, j + 1)]
            poly(part, material, [arc(r0, aa), arc(r1, aa), arc(r1, bb), arc(r0, bb)], lo, hi)

    def ring(part, material, d, thickness, lo, hi):
        r, rear = R + d, BACK + d
        band(part, material, r - thickness, r, lo, hi)
        for sign in (-1, 1):
            box(
                part,
                material,
                (X + sign * (r - thickness / 2), (Y + rear) / 2, (lo + hi) / 2),
                (thickness, rear - Y, hi - lo),
            )
        box(
            part,
            material,
            (X, rear - thickness / 2, (lo + hi) / 2),
            (2 * (r - thickness), thickness, hi - lo),
        )

    def tile_curve(r, lo, hi, n, rows, part, depth=0.03):
        gap = 0.0027 / r
        for i in range(n):
            a, b = -pi + pi * i / n + gap, -pi + pi * (i + 1) / n - gap
            for j in range(rows):
                z = lo + (hi - lo) * j / rows
                band(
                    part,
                    rng.choice(tiles),
                    r - depth,
                    r,
                    z + 0.0023,
                    z + (hi - lo) / rows - 0.0023,
                    a,
                    b,
                    1,
                )

    # D-shaped base with a convex southern end. A recessed inner shell
    # supports the window reveals without applying a decal to the wall.
    poly(C, base, plan(0.018), PAD, 0.223)
    poly(C, silk, plan(-0.147), 0.223, 0.231)
    poly(C, silk, plan(-0.147), 3.185, 3.213)
    from booth import fit_out

    fit_out(g, X, Y, R, zfloor=0.231)
    z0, dz = 0.223, 0.249
    z1, z2 = z0 + 4 * dz, z0 + 11 * dz
    for a, b, nrow in ((z0, z1, 4), (z2, 3.212, 1)):
        band(F, grout, R - 0.152, R - 0.009, a, b)
        tile_curve(R, a, b, 81, nrow, F)
    for a, b in ((z1 - 0.034, z1 + 0.024), (z2 - 0.027, z2 + 0.018)):
        band(W, alu, R - 0.126, R + 0.037, a, b)
    # Nine curved sections, each with a narrow compression gasket.
    for j in range(9):
        aa, bb = -pi + j * pi / 9, -pi + (j + 1) * pi / 9
        band(W, curtain[(j * 7 + 1) % 3], R - 0.096, R - 0.069, z1 + 0.019, z2 - 0.022, aa, bb, 8)
    for j in range(10):
        t = -pi + pi * j / 9
        box(W, gasket, (*arc(R - 0.061, t), (z1 + z2) / 2), (0.097, 0.060, z2 - z1 - 0.04), t)
        box(W, frame, (*arc(R - 0.013, t), (z1 + z2) / 2), (0.031, 0.039, z2 - z1 - 0.04), t)

    def panelwall(start, end, cols, openings):
        # Along-wall and outward directions, CCW perimeter.
        dx, dy = end[0] - start[0], end[1] - start[1]
        length, ang = hypot(dx, dy), atan2(dy, dx)
        pitch = length / cols

        def pos(u, v, z):
            return start[0] + u * cos(ang) + v * sin(ang), start[1] + u * sin(ang) - v * cos(ang), z

        def put(part, mat, u, v, z, w, d, h):
            box(part, mat, pos(u, v, z), (w, d, h), ang)

        for i in range(cols):
            r = next((cut for cut in openings if cut[0] <= i < cut[1]), None)
            spans = [(0, 12)] if r is None else [(0, r[2]), (r[3], 12)]
            u = (i + 0.5) * pitch
            for low, high in spans:
                if low == high:
                    continue
                put(F, grout, u, -0.081, z0 + dz * (low + high) / 2, pitch, 0.14, (high - low) * dz)
                for k in range(low, high):
                    put(
                        F,
                        rng.choice(tiles),
                        u,
                        -0.007,
                        z0 + (k + 0.5) * dz,
                        pitch - 0.005,
                        0.014,
                        dz - 0.0046,
                    )
        for i, j, low, high, n, kind in openings:
            u0, u1 = i * pitch, j * pitch
            w, u = u1 - u0, (u0 + u1) / 2
            a, b = z0 + low * dz, z0 + high * dz
            h, z = b - a, (b + a) / 2
            for edge in (u0 + 0.015, u1 - 0.015):
                put(W, gasket, edge, -0.104, z, 0.03, 0.087, h)
            for t in (a + 0.028, b - 0.028):
                put(W, alu, u, -0.018, t, w + 0.019, 0.115, 0.057)
            if low:
                put(W, rim, u, 0.022, a - 0.023, w + 0.055, 0.093, 0.048)
            for k in range(n + 1):
                uc = u0 + 0.029 + k * (w - 0.058) / n
                put(W, frame, uc, -0.042, z, 0.054, 0.087, h - 0.101)
                put(W, alu, uc, 0.002, z, 0.021, 0.014, h - 0.108)
            for k in range(n):
                uc = u0 + 0.029 + (k + 0.5) * (w - 0.058) / n
                wid = (w - 0.058) / n - 0.045
                if kind == "door":
                    add_door(g, pos, ang, u0, u1, a, b, "West" if start[0] == L else "East")
                else:
                    put(W, curtain[(k + 1) % 4], uc, -0.068, z, wid, 0.033, h - 0.105)
                    put(W, frame, uc, -0.026, b - 0.309, wid, 0.054, 0.037)
                    if kind == "bars":
                        for q in range(6):
                            us = uc + wid * (q - 2.5) / 6
                            rod(
                                W, frame, pos(us, 0.012, a + 0.042), pos(us, 0.012, b - 0.042), 0.008, 6
                            )
                        put(W, frame, uc, 0.015, z, wid, 0.024, 0.021)

    panelwall(
        (L, BACK),
        (L, Y),
        48,
        [(4, 14, 0, 10, 1, "door"), (18, 30, 4, 11, 2, "glass"), (32, 48, 4, 11, 2, "glass")],
    )
    panelwall(
        (H, Y),
        (H, BACK),
        48,
        [(0, 14, 4, 11, 2, "glass"), (19, 29, 0, 10, 1, "door"), (32, 44, 4, 10, 1, "bars")],
    )
    panelwall((H, BACK), (L, BACK), 50, [(5, 14, 3, 11, 1, "bars"), (22, 39, 3, 11, 2, "bars")])

    # Cantilevered roof with double tile fascia, a genuine recessed flat
    # roof, coping, drain outlets and short flashings.
    poly(P, silk, plan(0.399), 3.206, 3.301)
    poly(P, grout, plan(0.395), 3.301, 3.553)
    poly(P, "granite", plan(0.294), 3.552, 3.597)
    ring(P, rim, 0.431, 0.154, 3.536, 3.574)
    ring(P, grout, 0.481, 0.184, 3.574, 3.888)
    ring(P, rim, 0.512, 0.228, 3.888, 3.926)
    ring(P, silk, 0.522, 0.241, 3.926, 3.945)
    for r, low, high in ((R + 0.408, 3.302, 3.537), (R + 0.494, 3.577, 3.883)):
        tile_curve(r, low, high, 94, 1, P)
        back = BACK + r - R
        for s in (-1, 1):
            for k in range(54):
                w = (back - Y) / 54
                box(
                    P,
                    rng.choice(tiles),
                    (X + s * (r - 0.01), Y + (k + 0.5) * w, (low + high) / 2),
                    (0.02, w - 0.005, high - low),
                )
        for k in range(60):
            w = (r - 0.02) * 2 / 60
            box(
                P,
                rng.choice(tiles),
                (X - r + 0.02 + (k + 0.5) * w, back - 0.01, (low + high) / 2),
                (w - 0.005, 0.02, high - low),
            )
    for ex in (-1, 1):
        xx = X + ex * (R - 0.19)
        rod(P, frame, (xx, BACK - 0.06, 3.591), (xx, BACK - 0.06, 3.608), 0.119, 18)
        for i in range(-2, 3):
            box(P, alu, (xx + i * 0.031, BACK - 0.06, 3.611), (0.011, 0.155, 0.01))
    for y0 in (Y - 0.35, BACK - 1.47):
        box(P, base, (X, y0, 3.598), ((R + 0.25) * 2, 0.016, 0.006))
    xx, yy = H - 0.274, BACK + 0.099
    rod(C, panel, (xx, yy, 0.25), (xx, yy, 3.216), 0.056, 12)
    for z in (0.56, 1.88, 3.035):
        rod(C, alu, (xx, yy, z), (xx, yy, z + 0.028), 0.064, 12)
        box(C, alu, (xx, yy - 0.08, z), (0.057, 0.075, 0.033))
    rod(C, panel, (xx, yy, 0.25), (xx, yy + 0.157, 0.185), 0.056, 12)
    # Two wall lights.
    for x in (H - 0.12, L + 0.16):
        box(C, frame, (x, Y + 0.04, 3.181), (0.272, 0.153, 0.058))
        box(C, lamp, (x, Y + 0.04, 3.142), (0.218, 0.1, 0.028))

    # The west porch covers the turnstiles. The narrow southern porch
    # shelters the wide lane. Both have removable aluminum glazing rails.
    def canopy(x0, x1, y0, y1, postx, cols, rows):
        z = 2.987
        for x in postx:
            for y in (y0 + 0.087, y1 - 0.087):
                box(A, panel, (x, y, (z + PAD) / 2), (0.134, 0.134, z - PAD))
                box(A, alu, (x, y, PAD + 0.035), (0.178, 0.178, 0.07))
                box(A, panel, (x, y, z - 0.086), (0.147, 0.147, 0.193))
                for sx in (-1, 1):
                    for sy in (-1, 1):
                        rod(
                            A,
                            steel,
                            (x + sx * 0.075, y + sy * 0.075, PAD + 0.064),
                            (x + sx * 0.075, y + sy * 0.075, PAD + 0.079),
                            0.009,
                            6,
                        )
                # Narrow identification stripe with white chevrons.
                side = -1 if y <= (y1 + y0) * 0.5 else 1
                box(A, green, (x, y + side * 0.069, 1.36), (0.104, 0.008, 0.347))
                for q in (-1, 1):
                    beam(
                        A,
                        panel,
                        (x, y + side * 0.075, 1.44),
                        (x + 0.027 * q, y + side * 0.075, 1.409),
                        0.009,
                    )
                box(A, panel, (x, y + side * 0.076, 1.394), (0.009, 0.006, 0.084))
        for y in (y0 + 0.066, y1 - 0.066):
            box(A, panel, ((x0 + x1) / 2, y, z), (x1 - x0, 0.125, 0.128))
            box(A, alu, ((x0 + x1) / 2, y, z + 0.066), (x1 - x0, 0.129, 0.015))
        for x in (x0 + 0.0625, x1 - 0.0625):
            box(A, panel, (x, (y1 + y0) / 2, z), (0.125, y1 - y0 - 0.258, 0.128))
        dx, dy = (x1 - x0) / cols, (y1 - y0) / rows
        for i in range(cols + 1):
            x = x0 + dx * i
            box(A, cap, (x, (y0 + y1) / 2, z + 0.080), (0.029, y1 - y0, 0.029))
            if 0 < i < cols:
                box(A, alu, (x, (y0 + y1) / 2, z + 0.021), (0.037, y1 - y0 - 0.26, 0.088))
        for j in range(rows + 1):
            y = y0 + dy * j
            box(A, cap, ((x0 + x1) / 2, y, z + 0.077), (x1 - x0, 0.023, 0.03))
            for ii in range(cols + 1):
                xx = x0 + dx * ii
                rod(A, gasket, (xx, y, z + 0.094), (xx, y, z + 0.101), 0.026, 16)
                rod(A, alu, (xx, y, z + 0.101), (xx, y, z + 0.107), 0.023, 16)
                rod(A, steel, (xx, y, z + 0.107), (xx, y, z + 0.116), 0.011, 6)
        for x in postx:
            for y, s in ((y0 + 0.087, 1), (y1 - 0.087, -1)):
                beam(A, panel, (x, y, z - 0.374), (x, y + s * 0.34, z - 0.041), 0.052, 0.068)
                for side in (-1, 1):
                    rod(
                        A,
                        steel,
                        (x + side * 0.062, y, z - 0.34),
                        (x + side * 0.076, y, z - 0.34),
                        0.013,
                        6,
                    )
        for j in range(1, rows):
            box(A, alu, ((x0 + x1) / 2, y0 + dy * j, z + 0.029), (x1 - x0 - 0.24, 0.036, 0.067))
        for i in range(cols):
            for j in range(rows):
                box(
                    A,
                    blue,
                    (x0 + (i + 0.5) * dx, y0 + (j + 0.5) * dy, z + 0.081),
                    (dx - 0.023, dy - 0.017, 0.022),
                )
        mid = (x0 + x1) / 2
        box(A, frame, (mid, y1 - 0.067, z - 0.086), (1.111, 0.096, 0.051))
        box(A, lamp, (mid, y1 - 0.067, z - 0.119), (1.051, 0.072, 0.022))

    canopy(4.637, 7.939, -2.15, 1.51, (4.74, 7.574), 4, 3)
    canopy(9.382, 11.073, -7.635, -4.031, (9.478, 10.977), 2, 4)

    add_lanes(g)
    add_drive(g)
    add_rack(g)
