# SPDX-License-Identifier: MIT
"""North-facing lockers on the return side of the No. 9 parcel doorway."""

from itertools import pairwise
from math import cos, pi, sin
from random import Random

from huashan_sorting import label

# The JD opening needs six more modules of clear frontage. The east
# end stays at -978.25, on the original coping underneath the dormitory.
X = -989.05
Y = 282.69
DEPTH = 0.63
FLOOR = 1.345
WIDTH = 10.80
HEIGHT = 2.215
PITCH = 0.45
BLUE = "16388b"


def panel(s, a, b, low, high, color, layer=0):
    # Printed artwork faces +north. In this view the lettering runs west.
    y = Y - 0.014 + layer * 0.001
    s.mesh(
        [(X + u, y, FLOOR + h) for u, h in ((a, low), (a, high), (b, high), (b, low))],
        [(0, 1, 2, 3)],
        color,
    )


def emblem(s):
    # Close views at 01:08 on the way out, and 00:00 looking back.
    x, y, z = X + 0.90, Y - 0.009, FLOOR + 1.69

    def stroke(path, thickness, color):
        def p(a, b):
            return x + a, y, z + b

        for a, b in pairwise(path):
            s.beam(p(*a), p(*b), 0.003, thickness, color)

    bowl = [
        (0.221 * cos(i * pi / 24), 0.176 * sin(i * pi / 24) - 0.081)
        for i in range(25, 48)
    ]
    stroke([(-0.221, 0.102), *bowl[:11]], 0.057, "db2827")
    stroke(bowl[10:], 0.057, "f26626")
    stroke([bowl[-1], (0.221, 0.102)], 0.057, "ef7825")
    stroke(
        [
            (0.325 * cos(i * pi / 20), 0.229 * sin(i * pi / 20) + 0.02)
            for i in range(1, 20)
        ],
        0.055,
        BLUE,
    )
    panel(s, 0.708, 0.755, 1.872, 1.981, BLUE, 5)
    stroke([(0.127, 0.016), (-0.103, 0.016)], 0.053, BLUE)
    stroke([(0.026, 0.019), (-0.006, -0.169)], 0.056, BLUE)
    s.mesh(
        [
            (x + 0.047 * cos(i * pi / 8), y, z + 0.106 + 0.047 * sin(i * pi / 8))
            for i in range(16)
        ],
        [tuple(reversed(range(16)))],
        BLUE,
    )
    for i, ch in enumerate("校圆通"):
        label(s, ch, x + (1 - i) * 0.417, Y - 0.004, FLOOR + 0.946, 0.316, "1d2336")
    for i, ch in enumerate("自助取件"):
        label(s, ch, x + (1.5 - i) * 0.178, Y - 0.004, FLOOR + 0.523, 0.132, "32374c")
    panel(s, 0.265, 1.542, 0.300, 0.305, "ca4b35", 5)
    panel(s, 1.27, 1.542, 0.231, 0.304, "df5134", 5)
    panel(s, 0.265, 1.542, 0.231, 0.237, "ca4b35", 5)


def panorama(s):
    # One campus view wraps across the individual doors. The low red
    # buildings, palms and their reflections share the same waterline.
    rng = Random(609)
    for lo, hi, color in [
        (0.09, 0.43, "818979"),
        (0.43, 0.61, "7b8373"),
        (0.61, 0.71, "687466"),
        (0.71, 0.78, "4a5f50"),
        (0.78, 0.82, "9f7660"),
        (0.82, 0.87, "6a864e"),
        (0.87, 0.95, "587347"),
        (0.95, 1.1, "b2c8ca"),
        (1.1, 1.34, "c3d5e3"),
        (1.34, 1.57, "b9cfe7"),
        (1.57, 1.84, "afc9e8"),
        (1.84, 2.143, "a5c1e6"),
    ]:
        panel(s, 2.25, WIDTH, lo, hi, color)
    panel(s, 1.8, 2.25, 0.09, 0.70, "828975")
    panel(s, 1.8, 2.25, 0.70, 0.858, "576c51")
    panel(s, 1.8, 2.25, 0.858, 0.944, "bf6959")
    panel(s, 1.8, 2.25, 1.74, 2.143, "abc7e9")
    for j in range(int((WIDTH - 2.25) / 0.165)):
        u = 2.25 + 0.165 * j
        high = 0.93 + rng.uniform(0, 0.135)
        panel(s, u, u + 0.129, 0.872, high, "486449", 1)
        panel(s, u + 0.036, u + 0.193, 0.875, high - 0.029, "587350", 2)
        panel(s, u, u + 0.127, 0.65 - (high - 0.93) * 1.23, 0.71, "586f5a", 1)
    # Flat glazing and long light balcony bands are part of the print.
    for a, b, storeys in [
        (2.25, 3.82, 4),
        (4.07, 5.3, 3),
        (5.38, 6.61, 3),
        (7.44, 9.52, 3),
        (9.52, 10.33, 4),
        (10.33, WIDTH, 3),
    ]:
        top = 0.857 + 0.118 * storeys
        panel(s, a, b, 0.825, top, "b94e43", 3)
        panel(s, a, b, top, top + 0.026, "f4e8cd", 3)
        panel(s, a, b, 1.48 - top, 0.68, "81615a", 3)
        n = round((b - a) / 0.151)
        pitch = (b - a) / n
        for k in range(storeys):
            z = 0.852 + 0.118 * k
            panel(s, a, b, z, z + 0.013, "fee3cd", 4)
            panel(s, a, b, z + 0.024, z + 0.086, "823c32", 4)
            panel(s, a, b, 1.48 - z - 0.068, 1.48 - z - 0.058, "9e8972", 4)
            for j in range(n):
                u = a + j * pitch
                panel(
                    s,
                    u + 0.019,
                    u + pitch - 0.012,
                    z + 0.03,
                    z + 0.079,
                    rng.choice(("49606b", "626d75", "3c5264", "414654")),
                    5,
                )
                panel(
                    s,
                    u + pitch * 0.48,
                    u + pitch * 0.52,
                    z + 0.029,
                    z + 0.08,
                    "c8b4a2",
                    6,
                )
                if k == 0 and j % 3:
                    panel(s, u, u + pitch, z + 0.065, z + 0.102, "51966e", 6)
    for u, height in (
        (2.79, 0.756),
        (4.784, 0.606),
        (6.77, 0.542),
        (8.23, 0.589),
        (10.44, 0.766),
    ):
        top = 0.796 + height
        panel(s, u - 0.013, u + 0.018, 0.80, top, "513f35", 7)
        panel(s, u - 0.02, u + 0.015, max(0.11, 0.68 - height), 0.708, "54564c", 6)
        for side in [-1, 1]:
            for j in range(5):
                dx = side * (0.077, 0.178, 0.223, 0.197, 0.132)[j]
                dz = (0.221, 0.134, 0.024, -0.094, -0.193)[j] + 0.012 * side
                leaf = [
                    (u, top),
                    (u + dx * 0.51, top + dz * 0.49 + 0.062),
                    (u + dx, top + dz - 0.06),
                    (u + dx * 0.51, top + dz * 0.49 + 0.016),
                ]
                s.mesh(
                    [(X + a, Y - 0.006, FLOOR + h) for a, h in leaf],
                    [(0, 1, 3), (3, 1, 2)] if side > 0 else [(3, 1, 0), (2, 1, 3)],
                    ("405e46", "314c3d", "334d3e", "263b35", "395f43")[j],
                )
    for j in range(134):
        a = rng.uniform(2.25, WIDTH - 0.36)
        h = rng.uniform(0.12, 0.66)
        panel(
            s,
            a,
            a + rng.uniform(0.05, 0.35),
            h,
            h + 0.007,
            rng.choice(("aba899", "738780", "5f7365", "908c79")),
            7,
        )
    # Red corner of the second sheet visible near the end of the walkway.
    panel(s, 6.87, 7.65, 1.908, 2.142, "da523b", 4)
    panel(s, 6.933, 7.65, 1.862, 1.908, "e2653c", 4)
    panel(s, 7.014, 7.65, 1.845, 1.862, "f08636", 4)


def cabinet(s):
    s.barriers.append(
        ((X + WIDTH / 2, Y - DEPTH / 2, FLOOR + HEIGHT / 2), (WIDTH, DEPTH, HEIGHT), 0)
    )

    def case(a, b, z0, z1, front, c, back=0.166):
        s.box(
            (X + (a + b) / 2, Y - (back + front) / 2, FLOOR + (z0 + z1) / 2),
            (b - a, back - front, z1 - z0),
            c,
        )

    case(0, WIDTH, 0, 0.096, 0.014, "5b5c62", DEPTH)
    case(0, WIDTH, 0.096, 2.145, 0.166, "e5e4df", DEPTH)
    case(0, WIDTH, 2.145, HEIGHT, 0.008, "d7d5cf", DEPTH)
    # Keep the touchscreen genuinely recessed, even when viewed almost
    # parallel to the locker faces at the doorway.
    case(0, 1.8, 0.096, 2.145, 0.015, "e3e0e7")
    case(2.25, WIDTH, 0.096, 2.145, 0.015, "9dabb6")
    case(1.8, 2.25, 0.096, 0.944, 0.015, "98a1b4")
    case(1.8, 2.25, 1.74, 2.145, 0.015, "98a1b4")
    case(1.8, 2.25, 0.944, 1.74, 0.145, BLUE)
    for u in (1.808, 2.242):
        s.box((X + u, Y - 0.079, FLOOR + 1.343), (0.016, 0.137, 0.794), BLUE)
    for h in (0.948, 1.735):
        s.box((X + 2.025, Y - 0.079, FLOOR + h), (0.43, 0.137, 0.016), "3957ae")
    for h, w, d, height, c in [
        (1.409, 0.345, 0.136, 0.458, "17253e"),
        (1.421, 0.303, 0.13, 0.345, "abcdf6"),
        (1.563, 0.298, 0.124, 0.052, "4165ad"),
        (1.429, 0.198, 0.124, 0.124, "fbfbf6"),
        (1.299, 0.179, 0.124, 0.036, "3474d0"),
        (1.078, 0.156, 0.127, 0.115, "181d32"),
        (1.096, 0.101, 0.121, 0.016, "83e2e7"),
    ]:
        s.box((X + 2.025, Y - d, FLOOR + h), (w, 0.012, height), c)
    panel(s, 0, WIDTH, 0.038, 0.106, "f36c2d", 10)
    panel(s, 0, WIDTH, 0.107, 0.118, "ffd970", 10)
    panel(s, 0, WIDTH, 2.138, 2.209, "f04e30", 10)
    panel(s, 0, WIDTH, 2.126, 2.138, "ffac32", 10)
    panorama(s)
    emblem(s)
    # Leave a sliver of metal at the bottom edge of each door.
    for i in range(round(WIDTH / PITCH)):
        x = i * PITCH
        panel(s, x, x + 0.006, 0.111, 2.138, "525760", 12)
        for h in (0.434, 0.72, 0.944, 1.14, 1.34, 1.54, 1.74, 1.944):
            if i == 4 and 0.944 <= h <= 1.74:
                continue
            panel(s, x + 0.006, x + PITCH, h, h + 0.0055, "464955", 12)
            panel(s, x + 0.006, x + PITCH, h + 0.0055, h + 0.0085, "d7d8ce", 12)
    panel(s, WIDTH - 0.005, WIDTH, 0.111, 2.138, "555b68", 12)


def trolley(s):
    x, y = X - 0.48, 282.42
    steel = "7f7982"
    s.barriers.append(((x, y, FLOOR + 0.515), (0.81, 0.69, 1.03), 0))

    def at(u, v, z):
        return (x + u, y + v, FLOOR + z)

    for a in (-1, 1):
        for b in (-1, 1):
            u, v = 0.34 * a, 0.277 * b
            rim = [
                at(u + dx, v + 0.048 * cos(k * pi / 5), 0.048 + 0.048 * sin(k * pi / 5))
                for dx in (-0.018, 0.018)
                for k in range(10)
            ]
            faces = [tuple(reversed(range(10))), tuple(range(10, 20))]
            for k in range(10):
                j = (k + 1) % 10
                faces.append((k, j, j + 10, k + 10))
            s.mesh(rim, faces, "414049")
            s.box(at(u, v, 0.095), (0.045, 0.058, 0.085), steel)
            s.box(at(0.396 * a, 0.337 * b, 0.476), (0.017, 0.017, 0.698), steel)
        for h in (0.146, 0.815):
            s.box(at(0.397 * a, 0, h), (0.017, 0.686, 0.022), steel)
            s.box(at(0, 0.337 * a, h), (0.813, 0.017, 0.022), steel)
        for j in range(1, 10):
            h = 0.151 + 0.066 * j
            s.box(at(0.396 * a, 0, h), (0.005, 0.667, 0.005), "9c9498")
            s.box(at(0, 0.337 * a, h), (0.789, 0.005, 0.005), "9c9498")
        for j in range(-5, 6):
            s.box(at(0.071 * j, 0.338 * a, 0.486), (0.005, 0.005, 0.66), steel)
        for j in range(-4, 5):
            s.box(at(0.397 * a, 0.071 * j, 0.486), (0.005, 0.005, 0.66), steel)
    s.box(at(0, 0, 0.15), (0.787, 0.66, 0.039), "6f6a6c")
    # A loose sack protrudes over the rim. Use the same uneven fabric edge
    # for both sides of its black liner so that the mouth stays open.
    rng = Random(214)
    count = 20
    points = []
    for i in range(count):
        angle = 2 * pi * i / count
        top = 1.045 + 0.061 * sin(3 * angle) + rng.uniform(-0.024, 0.024)
        for w, d, h in [
            (0.24, 0.217, 0.169),
            (0.321, 0.286, 0.414),
            (0.307, 0.273, 0.731),
            (0.317, 0.269, top - 0.071),
            (0.315, 0.268, top),
            (0.288, 0.242, top - 0.01),
            (0.251, 0.218, 0.859),
        ]:
            r = rng.uniform(0.917, 1.075)
            points.append(at(0.032 + w * r * cos(angle), d * r * sin(angle), h))
    for j in range(count):
        for k in range(6):
            a = j * 7 + k
            b = ((j + 1) % count) * 7 + k
            color = (
                rng.choice(("753e8b", "824692", "6f3985", "8b519f"))
                if k < 3
                else "292332"
            )
            s.mesh(points[a : a + 2] + points[b : b + 2], [(0, 2, 1), (1, 2, 3)], color)
    s.mesh(points[6::7], [tuple(range(count))], "1b1722")
    for i in range(4):
        s.box(
            at((i % 2 - 0.5) * 0.184, (i // 2 - 0.5) * 0.136, 0.868),
            (0.188, 0.148, 0.083),
            ("542857", "302536", "773e7e", "3b2c41")[i],
            rng.uniform(-0.34, 0.34),
        )


def build(s):
    cabinet(s)
    trolley(s)
