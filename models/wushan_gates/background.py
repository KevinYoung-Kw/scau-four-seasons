# SPDX-License-Identifier: GPL-3.0-only
"""Distant, estimated planting. All vertices in each gate's local metric frame."""

from random import Random
from math import sin, cos, tau, hypot, ceil


def _field(g, seed):
    rng = Random(seed)
    u = rng.uniform
    shades = [
        g.material("grove_" + str(i), tint, 0.68)
        for i, tint in enumerate(
            ("#1c3726", "#23432d", "#2e5030", "#3d5a31", "#476934", "#597337", "#647f40", "#778948")
        )
    ]

    def tuft(x, y, z, w, h, c):
        # An irregular shadow core plus cut leaf-spray silhouettes of varied pitch.
        az = u(0, tau)
        vs = [(x, y, z - 0.69 * h), (x, y, z + 0.79 * h)]
        fs = []
        for layer in range(2):
            for j in range(8):
                a = az + j * tau / 8 + layer * 0.21
                rad = u(0.42, 0.88) * w
                vs.append(
                    (x + rad * cos(a), y + rad * sin(a), z + h * (u(-0.56, -0.05) + layer * 0.65))
                )
        for j in range(8):
            s, t = 2 + j, 2 + (j + 1) % 8
            fs.extend([(0, t, s), (1, s + 8, t + 8), (s, t, t + 8), (s, t + 8, s + 8)])
        g.mesh("GroveShadow", shades[max(0, c - 1)], vs, fs)
        for j in range(8):
            a = az + j * tau / 8
            px, py, pz = vs[j + 2]
            for k in range(7):
                if k == 3:
                    px, py, pz = vs[j + 10]
                d = a + u(-1.64, 1.64)
                length = u(0.30, 0.64) * w
                half = u(0.135, 0.30) * length
                vx, vy = cos(d) * length, sin(d) * length
                dx, dy = -sin(d) * half, cos(d) * half
                tilt = u(-0.39, 0.33) * h
                if k > 4:
                    tilt += 0.23 * h
                mx, my, mz = px + vx * 0.45, py + vy * 0.45, pz + 0.066 * h + 0.45 * tilt
                m = min(7, max(0, c + rng.choice([-1, 0, 0, 1, 2]) + (k >= 5)))
                g.mesh(
                    "GroveTips",
                    shades[m],
                    [
                        (px, py, pz),
                        (mx - dx, my - dy, mz),
                        (px + vx, py + vy, pz + tilt),
                        (mx + dx, my + dy, mz + u(-0.13, 0.13) * h),
                    ],
                    [(0, 1, 2), (0, 2, 3)],
                )

    def tree(x, y, h, r):
        a = u(0, tau)
        c = rng.choice([1, 2, 2, 3, 4])
        top = x + 0.36 * cos(a), y + 0.36 * sin(a), h * 0.44
        g.rod("GroveTimber", "bark", (x, y, -0.15), top, h * 0.015, 6)
        for j in range(7):
            theta = a + 2.4 * j
            d = r * (u(0.39, 0.67) if j < 5 else u(0.07, 0.22))
            p = (x + d * cos(theta), y + d * sin(theta), h * (u(0.52, 0.66) + 0.036 * j))
            g.rod("GroveTimber", "bark", top, p, h * 0.0068, 4)
            tuft(*p, r * u(0.47, 0.76), h * u(0.17, 0.26), c + (j > 4))

    def belt(x, y, X, Y, step, low, high, depth=2.0, under=True, width=0.34):
        dx, dy = X - x, Y - y
        length = hypot(dx, dy)
        px, py = -dy / length, dx / length
        n = ceil(length / step)
        for i in range(n):
            t = (i + u(0.14, 0.86)) / n
            off = u(-depth, depth)
            h = u(low, high)
            tree(x + t * dx + px * off, y + t * dy + py * off, h, h * width * u(0.82, 1.16))
        if under:
            m = ceil(length / 1.95)
            for i in range(m):
                t = (i + u(0.16, 0.84)) / m
                off = u(-0.93, 0.93)
                h = u(1.1, 3.0)
                tuft(
                    x + t * dx + px * off,
                    y + t * dy + py * off,
                    h * 0.56,
                    u(1.38, 2.15),
                    h * 0.78,
                    rng.choice([1, 2, 3, 4]),
                )

    return belt


def east(g):
    belt = _field(g, 12109)
    # Residential garden and the verge of Huijing North Road.
    belt(-77, -42, -13, -42, 5.6, 5.5, 11)
    belt(34, -42, 140, -42, 5.6, 5.5, 11)
    belt(-65, -48, 120, -48, 6.8, 9.5, 19, 1.1, False)
    # Leave a view through the grove to the dormitories and orange facade.
    belt(-90, 68, 133, 68, 6.1, 6.7, 12, 1.2)
    belt(-91, 49, -6, 49, 5.7, 7, 13)
    belt(9, 51, 105, 51, 7, 5, 9, 2.5, False)
    belt(103, -9, 103, 10, 7.9, 5.7, 9.5, 2.1, False)
    belt(45, 46, 93, 46, 9.2, 4.2, 6.8, 1.5, False)
    belt(-67, -11, -67, 28, 5.7, 6, 13)
    belt(-67, 41, -67, 56, 5.7, 6, 13)
    belt(143, -37, 143, 66, 6.3, 9, 17)


def west(g):
    belt = _field(g, 21346)
    # Two staggered layers beyond the brick screen. Keep trunks off the plaza.
    belt(22, 6, 22, 37, 4.4, 7.5, 12, 0.91)
    belt(29, 3, 30, 36, 4.1, 8, 15, 1.85)
    belt(37, -3, 37, 57, 4.1, 10, 19, 2.1)
    belt(27, -2, 62, -2, 5.6, 6.5, 12, 1.65)
    belt(51, 2, 53, 85, 5, 9, 17)
    belt(-35, -3, -35, 77, 5.5, 8, 19, 2.4)
    belt(-46, 1, -46, 73, 5.4, 10, 17, 2.8)
    belt(-40, 74, -9.6, 74, 4.4, 5.4, 10, 1.85)
    belt(10, 76, 54, 76, 5, 5.4, 10, 1.4)
    belt(-38, 103, 48, 103, 5, 11, 20, 2.2)
    # A narrow strip of greenery between the two background buildings.
    belt(2.6, 87, 2.6, 101, 3.8, 7, 15, 0.5, True, 0.26)
