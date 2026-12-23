# SPDX-License-Identifier: GPL-3.0-only
"""East entrance. Two armoured pedestrian aisles and two crosswise bike lanes.
Gate photo and walk-through at 00:59–01:10. Dimensions in m, partly estimated.
"""

from math import pi, sin, cos, sqrt

PAD = 0.13
MACHINE_X = (5.0, 6.16, 7.27)
STEEL, ALU, DARK, SEAL = "e_steel", "e_alu", "e_sash", "e_rubber"
RED, AMBER, GREEN, WHITE = "e_reflector", "e_amber", "e_teal", "e_white_steel"
SCREEN, GLASS, GO, STOP = "glass_e_screen", "glass_e_pane3", "glow_e_go", "glow_e_stop"


# The signs face the camera on the walk out of campus (local +Y side).
# The placement API uses closed-pose coordinates; moving labels are attached
# to their own rigid parts during assembly, never pinned to the floor.
WALK_Y = -0.516
CYCLE_X, CYCLE_Y, AXLE_Z = 10.22, -5.84, 1.055
POSTS = ((9.478, -1), (10.977, 1))
BOARD = (9.09, -7.97)
NOTICE = ("无广州号牌", "无校园牌证", "及配送外卖", "电动自行车", "禁止入校")


def signs():
    for x, text in zip(MACHINE_X, ("人行出口", "人行出口", "禁止出校")):
        yield text, (x, WALK_Y + 0.700, 0.795), (0, 1), 0.128, 0.455, True
    for x, side in POSTS:
        if side < 0:
            yield "入闸刷卡", (x + side * 0.046, CYCLE_Y, 0.663), (side, 0), 0.056, 0.292, True
    for y, text in [(-4.118, "非机动车出口"), (-7.548, "非机动车入口")]:
        yield text, (9.407, y, 1.555), (-1, 0), 0.075, 0.499, True
    x, y = BOARD
    for i, text in enumerate(NOTICE):
        yield text, (x - 0.011, y, 1.392 - i * 0.205), (-1, 0), 0.638, 0.123, False


def arms():
    # Housing, arm and shaft remain separate to retain the original rig IDs.
    for number, sign, length in [(1, 1, 1.57), (2, -1, 1.65)]:
        yield number, sign, length, CYCLE_X + sign * 0.055


def moving_signs():
    for sign, x in ((1, MACHINE_X[0]), (-1, MACHINE_X[1])):
        part = "Walk1L" if sign > 0 else "Walk1R"
        center = (x + sign * 0.430, WALK_Y + 0.012, 0.765)
        yield part, "出口", center, (0, 1), 0.109, 0.052, False
    for i, s, length, x in arms():
        center = (x + s * 0.024, CYCLE_Y + s * length * 0.54, AXLE_Z)
        yield "Cycle%dN" % i, "一车一杆", center, (s, 0), 0.296, 0.042, False


def add_lanes(g):
    box, rod, beam = g.box, g.rod, g.beam
    shell = g.material("e_brushed", "#babbb9", 0.30, 0.76)
    top = g.material("e_graphite", "#232f39", 0.23, 0.42)
    aqua = g.material("e_safety_edge", "#40979c", 0.32, 0.28)
    lens = g.material("e_detector", "#161b21", 0.14, 0.35)
    bolt = g.material("e_nickel", "#dce3ea", 0.2, 0.82)
    t = "Turnstile"

    def plate(x, y, w, d, r, lo, hi, mat):
        points = []
        for k, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
            for i in range(7):
                a = (k + i / 6) * pi / 2
                points.append((x + sx * (w / 2 - r) + r * cos(a), y + sy * (d / 2 - r) + r * sin(a)))
        g.poly(t, mat, points, lo, hi)

    def reader(x, y, direction):
        # Slightly tilted face panel, camera rings, LED and two tone perimeter.
        a = 0.20

        def point(u, v, w):
            return (x + u, y + direction * (v * cos(a) + w * sin(a)), 1.478 + w * cos(a) - v * sin(a))

        def screen(mat, z, halfW, halfH, thick, offset=0):
            v = [
                point(u, h, w + offset)
                for h in (z, z + thick)
                for u, w in ((-halfW, -halfH), (halfW, -halfH), (halfW, halfH), (-halfW, halfH))
            ]
            faces = [(0, 1, 2, 3), (7, 6, 5, 4)] + [
                (i, i + 4, (i + 1) % 4 + 4, (i + 1) % 4) for i in range(4)
            ]
            g.mesh(t, mat, v, [tuple(reversed(f)) for f in faces] if direction < 0 else faces)

        rod(t, DARK, (x, y, 1.105), (x, y, 1.337), 0.025, 20)
        rod(t, ALU, (x, y, 1.128), (x, y, 1.164), 0.048, 20)
        rod(t, STEEL, (x - 0.052, y, 1.333), (x + 0.052, y, 1.333), 0.035, 20)
        screen(ALU, -0.032, 0.103, 0.151, 0.062)
        screen(SEAL, 0.03, 0.10, 0.148, 0.009)
        screen(SCREEN, 0.039, 0.085, 0.105, 0.006, -0.014)
        screen(GO, 0.039, 0.06, 0.006, 0.003, -0.132)
        for u in (-0.029, 0.029):
            rod(t, bolt, point(u, 0.039, 0.119), point(u, 0.043, 0.119), 0.012, 16)
            rod(t, lens, point(u, 0.043, 0.119), point(u, 0.045, 0.119), 0.008, 16)
        for a0, a1 in ((-0.047, -0.024), (0.024, 0.047)):
            for h in (0.044, -0.073):
                beam(t, aqua, point(a0, 0.046, h), point(a1, 0.046, h), 0.003)
                q = a0 if a0 < 0 else a1
                beam(
                    t,
                    aqua,
                    point(q, 0.046, h),
                    point(q, 0.046, h + (-0.022 if h > 0 else 0.022)),
                    0.003,
                )

    for i, x in enumerate(MACHINE_X):
        y = WALK_Y
        for w, d, r, lo, hi, mat in [
            (0.285, 1.422, 0.062, PAD, 0.188, SEAL),
            (0.269, 1.404, 0.06, 0.188, 0.226, DARK),
            (0.256, 1.39, 0.028, 0.226, 1.063, shell),
            (0.272, 1.405, 0.064, 1.063, 1.082, ALU),
            (0.268, 1.402, 0.024, 1.082, 1.112, SEAL),
            (0.254, 1.384, 0.06, 1.112, 1.126, top),
        ]:
            plate(x, y, w, d, r, lo, hi, mat)
        for side in (-1, 1):
            # Etched maintenance covers, optical pairs and their housings.
            for dy in (-0.38, 0.38):
                xx = x + side * 0.129
                box(t, DARK, (xx, y + dy, 0.624), (0.005, 0.489, 0.734))
                box(t, shell, (xx + side * 0.003, y + dy, 0.624), (0.005, 0.481, 0.726))
                for z in (0.455, 0.854):
                    box(t, SEAL, (xx + side * 0.007, y + dy, z), (0.009, 0.373, 0.05))
                    for o in (-0.145, 0, 0.145):
                        rod(
                            t,
                            lens,
                            (xx + side * 0.01, y + dy + o, z),
                            (xx + side * 0.017, y + dy + o, z),
                            0.018,
                            16,
                        )
                for z in (0.297, 0.956):
                    for o in (-0.21, 0.21):
                        rod(
                            t,
                            bolt,
                            (xx + side * 0.005, y + dy + o, z),
                            (xx + side * 0.009, y + dy + o, z),
                            0.007,
                            8,
                        )
            tip = y + side * 0.695
            # Separate red / green LED strips immediately below the black cap.
            for j in (-1, 1):
                light = (STOP if (i == 1 and j > 0) or (i == 2 and j < 0) else GO)
                if (i == 0 and j < 0) or (i == 2 and j > 0 and side < 0):
                    light = SEAL
                elif side < 0:
                    light = GO if light == STOP else STOP
                box(t, light, (x + j * 0.055, tip + side * 0.010, 1.096), (0.105, 0.012, 0.017))
                if light != SEAL:
                    box(t, light, (x + j * 0.134, y + side * 0.613, 1.096), (0.004, 0.128, 0.017))
            if side > 0:
                box(t, WHITE, (x, tip + 0.001, 0.795), (0.183, 0.002, 0.538))
                box(t, GREEN, (x, tip + 0.003, 0.795), (0.17, 0.002, 0.526))
            # Low service release and keyhole.
            box(t, DARK, (x, tip, 0.264), (0.073, 0.004, 0.015))
            for j in (-1, 1):
                rod(t, bolt, (x + j * 0.043, tip, 0.264),
                    (x + j * 0.043, tip + side * 0.004, 0.264), 0.005, 10)
            # Inductive pad with three signal arcs. No user data or actual QR.
            yy = y + side * 0.526
            plate(x, yy, 0.171, 0.207, 0.021, 1.126, 1.134, ALU)
            plate(x, yy, 0.16, 0.196, 0.019, 1.134, 1.138, SCREEN)
            for r in (0.024, 0.036, 0.048):
                pts = [
                    (x + sin(h) * r, yy + side * (cos(h) * r - 0.022), 1.14)
                    for h in [(-0.91 + 0.182 * k) for k in range(11)]
                ]
                for a, b in zip(pts, pts[1:]):
                    beam(t, WHITE, a, b, 0.003)
            rod(t, GO, (x, yy - side * 0.025, 1.138), (x, yy - side * 0.025, 1.142), 0.007, 16)
            for j in (-1, 1):
                box(t, GO, (x + j * 0.111, y + side * 0.348, 1.127), (0.006, 0.492, 0.004))
        if i < 2:
            reader(x, y - 0.23, -1)
        if i > 0:
            reader(x, y + 0.23, 1)

    # Two rotating glazed leaves per aisle. The upper and lower clips, rubber
    # leading edges and visible hinge sleeves rotate with the glass.
    for i, (x1, x2) in enumerate(zip(MACHINE_X, MACHINE_X[1:])):
        mid = (x1 + x2) / 2
        for s, x in ((1, x1), (-1, x2)):
            px, py = x + s * 0.174, WALK_Y
            part = "Walk" + str(i + 1) + ("L" if s > 0 else "R")
            g.joints[part] = (
                (px, py, 0.663),
                "Z",
                s * (90 if i == 0 else -90),
                "walk" + str(i + 1),
                0.0,
            )
            length = abs(mid - px) - 0.009
            for h in (0.308, 1.025):
                box(t, DARK, (x + s * 0.151, py, h), (0.065, 0.102, 0.059))
                rod(t, STEEL, (px, py, h - 0.029), (px, py, h + 0.029), 0.035, 24)
            rod(part, STEEL, (px, py, 0.341), (px, py, 0.992), 0.032, 24)
            for z in (0.441, 0.914):
                rod(part, DARK, (px, py, z - 0.073), (px, py, z + 0.073), 0.037, 24)
                box(part, ALU, (px + s * 0.056, py, z), (0.094, 0.048, 0.116))
                for d in (-1, 1):
                    rod(
                        part,
                        bolt,
                        (px + s * 0.077, py + d * 0.024, z),
                        (px + s * 0.077, py + d * 0.029, z),
                        0.011,
                        12,
                    )

            def leaf(mat, a, b, z, h, d):
                box(part, mat, (px + s * (a + b) / 2, py, z), (b - a, d, h))

            leaf(GLASS, 0.035, length - 0.012, 0.67, 0.609, 0.016)
            leaf(aqua, 0.032, length - 0.012, 0.975, 0.004, 0.017)
            leaf(aqua, 0.032, length - 0.012, 0.364, 0.004, 0.017)
            leaf(DARK, length - 0.012, length, 0.67, 0.625, 0.028)
            # Thin enamel decals on both faces, attached to the transparent leaf.
            center = px + s * 0.256
            for side in (-1, 1):
                def point(v, u=0, h=0):
                    return center + u, py + side * v, 0.765 + h

                allow = (side > 0) == (i == 0)
                color = GREEN if allow else (RED if s < 0 else AMBER)
                rod(part, WHITE, point(0.008), point(0.0095), 0.084, 36)
                rod(part, color, point(0.0095), point(0.011), 0.077, 36)
                if not allow:
                    for k in (-1, 1):
                        beam(part, WHITE, point(0.012, -0.044, k * 0.044),
                             point(0.012, 0.044, -k * 0.044), 0.002, 0.011)
                elif side < 0:
                    beam(part, WHITE, point(0.012, 0, -0.047), point(0.012, 0, 0.038), 0.012, 0.002)
                    for k in (-1, 1):
                        beam(part, WHITE, point(0.012, k * 0.039, 0),
                             point(0.012, 0, 0.043), 0.002, 0.012)

    # West-side stainless rails. Extend to the cabinet so that there is
    # no path between the gate jamb and the end of the queue divider.
    def rail(x, a, b, across=False):
        def p(u, z):
            return (u, x, z) if across else (x, u, z)

        for u in (a, b):
            rod(t, ALU, p(u, 0.13), p(u, 1.103), 0.026, 12)
            box(t, ALU, p(u, 0.148), (0.102, 0.103, 0.036))
        for z in (0.333, 1.095):
            rod(t, STEEL, p(a, z), p(b, z), 0.024, 12)
        n = round((b - a) / 0.158)
        for i in range(1, n):
            u = a + (b - a) * i / n
            rod(t, STEEL, p(u, 0.332), p(u, 1.096), 0.011, 8)
            if i % 2:
                rod(t, RED, p(u, 0.513), p(u, 0.968), 0.017, 10)

    for x, a in ((4.747, 0.27), (-4.743, 0.691)):
        if x > 0:
            rail(x, a, 1.257)
            a = 1.604
        pivot = (a + 5.55) / 2
        rail(x, a, pivot - 0.043)
        rail(x, pivot + 0.043, 5.55)
    rail(-7.689, 9.65, 12.09, True)
    rail(-5.84, 11.157, 12.21, True)
    # Close the bypass between the rounded booth and the last bike pedestal.
    rail(10.22, -4.135, -3.78)
    for z in (0.356, 0.978):
        rod(t, STEEL, (10.22, -4.193, z), (10.22, -3.716, z), 0.024, 16)
    # Two guard rails and no square-ended floor blocks between the two lanes.
    for u, v in ((4.808, 4.868), (7.4, 7.536), (7.611, 7.734)):
        box(t, STEEL, ((u + v) / 2, -0.516, 0.65), (v - u, 0.057, 0.86))
    add_cycle(g, bolt)
    hump(g, 9.205, -7.49, -5.91, 0.327, 0.043, 6)
    hump(g, 7.68, -7.49, -5.91, 0.318, 0.039, 6)


def add_cycle(g, bolt):
    """Twin central machines on a shared line, as seen at 01:05–01:09."""
    t, y = "CycleAccess", CYCLE_Y
    box, rod = g.box, g.rod
    yellow = g.material("e_powder_ochre", "#e4a134", 0.404, 0.177)
    lid = g.material("e_sunlit_cap", "#f4b342", 0.35, 0.21)
    blue = g.material("e_cycle_notice", "#108ebd", 0.54)
    ink = "e_graphite"
    for i, s, length, x in arms():
        cx = CYCLE_X + s * 0.271

        def shell(mat, a, b, w, d, cut):
            w, d = w / 2, d / 2
            pts = [(w - cut, -d), (w, -d + cut), (w, d - cut), (w - cut, d),
                   (-w + cut, d), (-w, d - cut), (-w, -d + cut), (-w + cut, -d)]
            g.poly(t, mat, [(cx + u, y + v) for u, v in pts], a, b)

        shell(ink, PAD, 0.149, 0.321, 0.288, 0.013)
        shell(yellow, 0.149, 0.191, 0.313, 0.284, 0.01)
        shell(yellow, 0.191, 1.134, 0.297, 0.263, 0.009)
        shell(DARK, 1.134, 1.139, 0.292, 0.26, 0.009)
        shell(lid, 1.139, 1.259, 0.307, 0.275, 0.013)
        shell(lid, 1.259, 1.264, 0.296, 0.264, 0.014)
        # Flush maintenance panel, key cylinder and side vents.
        box(t, DARK, (cx + s * 0.149, y, 0.649), (0.003, 0.218, 0.867))
        box(t, yellow, (cx + s * 0.151, y, 0.649), (0.003, 0.213, 0.86))
        rod(t, bolt, (cx + s * 0.152, y - 0.059, 0.86),
            (cx + s * 0.161, y - 0.059, 0.86), 0.016, 20)
        box(t, SEAL, (cx + s * 0.162, y - 0.059, 0.86), (0.002, 0.004, 0.016))
        for face in (-1, 1):
            for k in range(6):
                z = 0.496 + k * 0.024
                box(t, DARK, (cx, y + face * 0.132, z), (0.129, 0.002, 0.005))
                box(t, lid, (cx, y + face * 0.134, z + 0.005), (0.136, 0.006, 0.006))
            box(t, SEAL, (cx, y + face * 0.134, 0.788), (0.064, 0.008, 0.132))
            for z in (0.764, 0.812):
                rod(t, SCREEN, (cx, y + face * 0.138, z),
                    (cx, y + face * 0.143, z), 0.017, 16)
        # The gearbox and the boom share a shaft parallel to local X.
        # Longitudinally stagger the two assemblies so they lift independently.
        part, hub = "Cycle%dN" % i, "Cycle%dS" % i
        for key in (part, hub):
            g.joints[key] = ((x, y, AXLE_Z), "X", 88.5 * s, "cycle%d" % i, 0.0)

        def axle(u, v=0, w=0):
            return x + s * u, y + v, AXLE_Z + w

        rod(t, ink, axle(0.0675), axle(0.0576), 0.078, 36)
        rod(hub, ALU, axle(0.057), axle(0.048), 0.063, 36)
        rod(hub, STEEL, axle(0.048), axle(0.029), 0.052, 36)
        box(hub, DARK, axle(0.025, 0.039 * s), (0.008, 0.173, 0.099))
        box(hub, STEEL, axle(-0.024, 0.039 * s), (0.006, 0.173, 0.097))
        for u in (0.03, -0.027):
            for d in (-1, 1):
                for h in (-1, 1):
                    p = (s * (0.039 + d * 0.054), h * 0.027)
                    rod(hub, bolt, axle(u, *p), axle(u * 1.15, *p), 0.008, 6)
        box(part, WHITE, axle(0, s * (length - 0.05) / 2), (0.042, length + 0.03, 0.089))
        box(part, SEAL, axle(0, s * (length - 0.005)), (0.045, 0.012, 0.091))
        for side in (-1, 1):
            for d in (0.265, length - 0.204):
                box(part, RED, axle(side * 0.022, s * d), (0.002, 0.237, 0.055))
            box(part, ALU, axle(side * 0.022, s * length / 2, -0.038), (0.002, length - 0.29, 0.005))
        box(part, GREEN, axle(0.022, s * length * 0.54), (0.002, 0.395, 0.066))

    for x, direction in POSTS:
        box(t, ink, (x, y, 0.147), (0.178, 0.163, 0.034))
        for dx in (-0.067, 0.067):
            for dy in (-0.059, 0.059):
                rod(t, bolt, (x + dx, y + dy, 0.164), (x + dx, y + dy, 0.172), 0.011, 6)
        box(t, ink, (x, y, 0.727), (0.081, 0.092, 1.126))
        if direction < 0:
            box(t, WHITE, (x + direction * 0.042, y, 0.663), (0.002, 0.083, 0.335))
            box(t, GREEN, (x + direction * 0.044, y, 0.663), (0.002, 0.078, 0.329))
        box(t, SEAL, (x + direction * 0.046, y, 1.085), (0.014, 0.107, 0.136))
        box(t, STOP, (x + direction * 0.054, y, 1.137), (0.003, 0.059, 0.009))
        # An inclined display bezel, camera lens and sun hood.
        def pos(u, z):
            return x + direction * (u - 0.21 * z), y, 1.432 + z
        for mat, u, w, h, d in [
            (ink, 0, 0.163, 0.156, 0.062), (ALU, 0.032, 0.151, 0.15, 0.005),
            (SCREEN, 0.036, 0.142, 0.146, 0.005), (DARK, 0.04, 0.117, 0.105, 0.004),
        ]:
            g.beam(t, mat, pos(u, -h), pos(u, h), w, d)
        rod(t, bolt, pos(0.038, 0.127), pos(0.044, 0.127), 0.012, 20)
        rod(t, "e_detector", pos(0.044, 0.127), pos(0.046, 0.127), 0.008, 16)
        box(t, ink, pos(0.019, 0.159), (0.103, 0.17, 0.007))

    # Removable notice and directions transcribed from the video.
    for cy in (-4.118, -7.548):
        box(t, GREEN, (9.4092, cy, 1.52), (0.0024, 0.118, 0.637))
        for d in (-1, 1):
            g.beam(t, WHITE, (9.406, cy + 0.041, 1.255),
                   (9.406, cy + 0.011, 1.255 + d * 0.024), 0.004, 0.008)
        box(t, WHITE, (9.406, cy, 1.255), (0.004, 0.077, 0.008))
    x, y = BOARD
    box(t, blue, (x, y, 0.982), (0.02, 0.744, 1.1))
    for d in (-1, 1):
        cy = y + d * 0.378
        box(t, DARK, (x, cy, 0.837), (0.023, 0.021, 1.414))
        box(t, DARK, (x, cy, 0.143), (0.393, 0.027, 0.026))
        g.beam(t, DARK, (x + 0.186, cy, 0.15), (x, cy, 0.429), 0.017, 0.017)
    for z in (0.432, 1.532):
        box(t, ALU, (x, y, z), (0.025, 0.749, 0.016))


def hump(g, x, a, b, w, h, n):
    # Circular rubber cross-section; half-round tapered ends. The grooves,
    # anchor caps and tread ribs lie on the curved surface, not a flat lid.
    part = "SpeedHump"
    top = PAD + 0.0015
    r = (w * w / 4 + h * h) / (2 * h)

    def z(u):
        return top + sqrt(max(0, r * r - u * u)) - r + h

    m = 32

    def tile(y0, y1, left, right, mat):
        us = [w * (i / m - 0.5) for i in range(m + 1)]
        verts = []
        for u in us:
            t = sqrt(max(0, 1 - (u / (w / 2)) ** 2))
            lo = y0 + left * (1 - t)
            hi = y1 - right * (1 - t)
            for y, v in ((lo, PAD - 0.011), (hi, PAD - 0.011), (hi, z(u)), (lo, z(u))):
                verts.append((x + u, y, v))
        faces = [(3, 2, 1, 0), (4 * m, 4 * m + 1, 4 * m + 2, 4 * m + 3)]
        for i in range(m):
            for j in range(4):
                k = i * 4 + j
                l = i * 4 + (j + 1) % 4
                faces.append((k, l, l + 4, k + 4))
        g.mesh(part, mat, verts, faces)

    for j in range(n):
        lo = a + j * (b - a) / n + 0.001
        hi = lo + (b - a) / n - 0.002
        mat = AMBER if j % 2 else SEAL
        tile(lo, hi, 0.134 if j == 0 else 0, 0.134 if j == n - 1 else 0, mat)
        yc = (lo + hi) * 0.5
        for s in (-1, 1):
            u = w * 0.28 * s
            dx = -u / r
            dz = sqrt(1 - dx * dx)

            def p(t):
                return (x + u - dx * t, yc, z(u) + dz * t)

            g.rod(part, DARK, p(-0.002), p(0.0015), 0.02, 20)
            g.rod(part, ALU, p(0.0015), p(0.003), 0.011, 6)
        for dy in (-0.076, -0.048, 0.048, 0.076):
            for s in (-1, 1):
                for k in range(6):
                    pts = []
                    for j2 in (k, k + 1):
                        u = s * (0.01 + j2 * 0.017)
                        pts.append((x + u, yc + dy + (0.015 - abs(u) * 0.2), z(u) + 0.0008))
                    g.beam(part, mat, *pts, 0.008, 0.003)
