# SPDX-License-Identifier: MIT
"""Vehicles at the loading edge outside the No. 9 parcel counter."""

from itertools import pairwise
from math import cos, pi, sin

BLUE = "275598"
NAVY = "183966"
EDGE = "4474b2"
STEEL = "878e95"
TRIM = "454b52"
RUBBER = "23252c"
GLASS = "344753"
YELLOW = "f5b728"


class Vehicle:
    """Local +y points towards the front wheels, with z measured from paving."""

    def __init__(self, scene, x, y, yaw):
        self.scene = scene
        self.x, self.y, self.yaw = x, y, yaw
        self.c, self.s = cos(yaw), sin(yaw)

    def park(self, key, asset, paint):
        """One ENU record replaces BOTH baked mesh and obstacle in playable exports."""
        bays = getattr(self.scene, "ride_bays", None)
        if bays is None:
            return False
        x, y, h = self.at(0, 0, 0)
        bays.append(
            {
                "key": key,
                "asset": asset,
                "paint": paint,
                "at": [x, y, h],
                "yaw": self.yaw,
            }
        )
        return True

    def at(self, u, v, h):
        return (
            self.x + self.c * u - self.s * v,
            self.y + self.s * u + self.c * v,
            PARK[2] + h,
        )

    def box(self, x, y, z, w, d, h, color):
        self.scene.box(self.at(x, y, z), (w, d, h), color, self.yaw)

    def beam(self, a, b, w, h, color):
        self.scene.beam(self.at(*a), self.at(*b), w, h, color)

    def wheel(self, x, y, radius, width):
        # Extrude along the axle, leaving the rim and central hub recessed.
        n = 24 if radius > 0.3 else 12

        def ring(offset, scale):
            r = radius * scale
            return [
                self.at(
                    x + offset * width,
                    y + r * cos(i * 2 * pi / n),
                    radius + r * sin(i * 2 * pi / n),
                )
                for i in range(n)
            ]

        def strip(a, b, color):
            self.scene.mesh(
                a + b,
                [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)],
                color,
            )

        strip(ring(-0.4, 1), ring(0.4, 1), "1b1e21")
        for side in (-1, 1):
            rim = ring(side * 0.4, 1)
            for w, r, col in (
                (0.5, 0.9, RUBBER),
                (0.5, 0.57, "303036"),
                (0.51, 0.52, STEEL),
                (0.44, 0.44, TRIM),
                (0.44, 0.22, "6b7173"),
                (0.55, 0.2, TRIM),
            ):
                inner = ring(side * w, r)
                if side == 1:
                    strip(rim, inner, col)
                else:
                    strip(inner, rim, col)
                rim = inner
            self.scene.mesh(rim, [list(range(n))[::side]], "93999e")


# The rear face of the box is the survey datum. The rear protection
# projects 110 mm past it. The front bumper ends at +5.885 m.
LENGTH = 5.995
BOX = 4.20
WIDTH = 2.11
TOP = 3.40
# Heights above the tyre contact plane. The load surface fits the No. 9
# dock. Its lower face is where the chassis crossmembers end.
DECK = 1.10
FLOOR_THICKNESS = 0.094
UNDERSIDE = DECK - FLOOR_THICKNESS
REAR = 1.486
FRONT = REAR + 3.365
TYRE = 0.372


def plate(v, front=False):
    # Blue plate with a white border. Deliberately omit the registration.
    y, z, side = (5.859, 0.567, 1) if front else (-0.073, 0.676, -1)
    v.box(0, y, z, 0.457, 0.025, 0.16, "242937")
    v.box(0, y + side * 0.014, z, 0.443, 0.006, 0.142, "c7ced6")
    v.box(0, y + side * 0.019, z, 0.431, 0.006, 0.13, "28559c")
    for x in (-0.161, 0.161):
        v.box(x, y + side * 0.023, z + 0.047, 0.011, 0.006, 0.01, STEEL)


def cargo(v):
    # Steel box, 4.2 m from the back doors to the front wall. Ribbed
    # sides are folded sheet rather than a second layer of cuboids.
    roof = TOP - 0.064
    clear = roof - DECK
    mid = (roof + DECK) / 2
    sill = (DECK + UNDERSIDE) / 2
    v.box(0, BOX / 2, sill, WIDTH - 0.012, BOX, FLOOR_THICKNESS, "50647e")
    v.box(0, BOX / 2, TOP - 0.032, WIDTH, BOX, 0.064, EDGE)
    v.box(0, BOX - 0.028, mid, 1.958, 0.056, clear, BLUE)
    # The stainless wear strip at the rear ends flush with the load floor.
    v.box(0, -0.007, DECK - 0.007, 2.098, 0.014, 0.014, "bec3c6")
    for sign in (-1, 1):
        for y in (0.038, BOX - 0.038):
            v.box(sign * 1.017, y, mid, 0.076, 0.076, clear, EDGE)
        for k in range(25):
            lo = 0.076 + k * (BOX - 0.152) / 25
            profile = [
                (0, 1.027),
                (0.012, 1.027),
                (0.029, 1.052),
                (0.139, 1.052),
                ((BOX - 0.152) / 25, 1.027),
            ]
            for idx, ((a, u), (b, w)) in enumerate(pairwise(profile)):
                v.scene.mesh(
                    [
                        v.at(sign * x, lo + t, z)
                        for t, x, z in (
                            (a, u, DECK),
                            (b, w, DECK),
                            (b, w, roof),
                            (a, u, roof),
                        )
                    ],
                    [list(range(4))[::sign]],
                    (NAVY, "20477e", BLUE, "3865a1")[idx],
                )
        for k in range(19):
            v.box(
                sign * 1.052,
                0.119 + 0.22 * k,
                sill,
                0.006,
                0.161,
                0.054,
                "d9413b" if k % 2 else "ebeada",
            )
        for y in (0.18, 2.1, 4.02):
            v.box(sign * 1.049, y, UNDERSIDE + 0.008, 0.012, 0.069, 0.022, "ffaf44")
        # Painted leaves, pressed vertical folds and the rear seal.
        v.box(sign * 0.496, 0.014, mid, 0.954, 0.051, clear - 0.014, "3161a2")
        for d in (0.373, 0.61, 0.794):
            v.box(sign * d, -0.013, mid, 0.015, 0.005, clear - 0.18, "285691")
            v.box(sign * (d + 0.01), -0.013, mid, 0.005, 0.005, clear - 0.18, "3c6caf")
        v.box(sign * 0.982, -0.011, mid, 0.016, 0.018, clear, "1a325a")
        for k in range(13):
            v.box(
                sign * 1.021,
                -0.006,
                DECK + (k + 0.5) * clear / 13,
                0.044,
                0.014,
                0.146,
                "e5e6da" if not k % 2 else "d42c38",
            )
        for z in (DECK + 0.254, mid, roof - 0.244):
            v.box(sign * 0.931, -0.023, z, 0.161, 0.023, 0.049, "566278")
            v.scene.cylinder(v.at(sign * 0.994, -0.048, z), 0.021, 0.116, STEEL, 10)
            for a in (0.875, 0.926):
                v.box(sign * a, -0.038, z, 0.011, 0.01, 0.012, "bcbcb6")
        # Each long lock rod closes in two cam brackets with a short
        # pivoting handle. The still at 64.7 s shows both handles level.
        x = sign * 0.143
        v.scene.cylinder(v.at(x, -0.046, mid), 0.018, clear + 0.05, "92999e", 12)
        v.box(x + 0.009, -0.062, mid, 0.004, 0.004, clear, "d1d3cd")
        for z in (DECK + 0.02, DECK + 0.118, 1.68, roof - 0.109, roof - 0.017):
            v.box(x, -0.045, z, 0.102, 0.065, 0.05, "465266")
            v.box(x, -0.08, z, 0.052, 0.015, 0.033, "abb2b9")
        v.box(sign * 0.301, -0.047, 1.478, 0.088, 0.064, 0.129, "404c5c")
        v.beam((x, -0.063, 1.54), (sign * 0.223, -0.086, 1.475), 0.026, 0.039, STEEL)
        v.box(sign * 0.294, -0.085, 1.475, 0.168, 0.026, 0.028, "92969c")
        v.box(sign * 0.426, -0.086, 1.475, 0.138, 0.034, 0.033, "292b32")
        v.box(sign * 0.302, -0.094, 1.481, 0.037, 0.017, 0.079, "717780")
    v.box(0, -0.005, mid, 0.03, 0.015, clear, "142e53")
    for k in range(11):
        v.box(
            -0.925 + k * 0.185,
            -0.007,
            TOP - 0.032,
            0.148,
            0.015,
            0.037,
            "c6383a" if k % 2 else "e9e4d9",
        )
        v.box(
            -0.925 + k * 0.185,
            -0.007,
            sill,
            0.148,
            0.015,
            0.051,
            "e9e4d9" if k % 2 else "c6383a",
        )
    v.box(0.791, -0.019, DECK + 0.153, 0.267, 0.012, 0.067, "c5c7bc")
    for i in range(9):
        v.box(0.684 + 0.026 * i, -0.027, DECK + 0.153, 0.013, 0.008, 0.027, "505666")


def moped(v):
    def shell(y, z, w, d, h, color):
        # Bevelled shoulders on the saddle, leg shield and battery cover.
        def outline(k, scale):
            return [
                v.at(a * w * scale, y + b * d * scale, z + k * h)
                for a, b in (
                    (-0.34, -0.5),
                    (0.34, -0.5),
                    (0.5, -0.315),
                    (0.5, 0.31),
                    (0.31, 0.5),
                    (-0.31, 0.5),
                    (-0.5, 0.31),
                    (-0.5, -0.315),
                )
            ]

        points = outline(-0.5, 0.83) + outline(0.22, 1) + outline(0.5, 0.8)
        faces = [
            (i + j, i + (j + 1) % 8, i + 8 + (j + 1) % 8, i + 8 + j)
            for i in (0, 8)
            for j in range(8)
        ]
        v.scene.mesh(
            points, faces + [list(range(16, 24)), list(range(7, -1, -1))], color
        )

    v.wheel(0, -0.487, 0.21, 0.107)
    v.wheel(0, 0.496, 0.21, 0.107)
    shell(0, 0.212, 0.346, 0.972, 0.095, RUBBER)
    shell(-0.369, 0.442, 0.405, 0.652, 0.376, YELLOW)
    shell(-0.343, 0.667, 0.414, 0.674, 0.134, "2f3033")
    shell(0.503, 0.427, 0.152, 0.343, 0.094, YELLOW)
    v.box(0, -0.697, 0.516, 0.193, 0.034, 0.078, "b12425")
    v.box(0, -0.682, 0.43, 0.171, 0.072, 0.171, RUBBER)
    v.box(0, -0.722, 0.412, 0.169, 0.022, 0.093, "bac4bb")
    for side in (-1, 1):
        v.beam(
            (side * 0.08, 0.497, 0.209), (side * 0.08, 0.279, 0.937), 0.032, 0.04, TRIM
        )
        v.beam(
            (side * 0.107, -0.07, 0.191),
            (side * 0.14, -0.217, 0.022),
            0.021,
            0.025,
            RUBBER,
        )
    v.beam((0, 0.272, 0.233), (0, 0.349, 0.615), 0.268, 0.085, YELLOW)
    shell(0.32, 0.657, 0.337, 0.23, 0.273, YELLOW)
    shell(0.28, 0.895, 0.282, 0.254, 0.169, RUBBER)
    v.box(0, 0.409, 0.891, 0.178, 0.016, 0.086, "edead5")
    v.box(0, 0.252, 0.928, 0.613, 0.048, 0.046, RUBBER)


# Back square to the straight dock. The rearmost guard clears the lip
# at y=284.058 by 62 mm. Keep the adjacent scooter on its own parking line.
PARK = (-994.741, 284.23, 0.232)
YAW = 0.0


def build(s):
    # Always retain the sack. The scooter can use a live parking bay.
    # From the glass door the yellow moped is to the right of the
    # tailgate. Its front wheel points toward the loading edge.
    bike = Vehicle(s, -992.74, 285.02, 2.82)
    if not bike.park("dock", "yellow", YELLOW):
        moped(bike)
        s.barriers.append((bike.at(0, 0, 0.474), (0.417, 1.416, 0.948), bike.yaw))
    # Soft pink sack visible on the paving by the rear wheel in both clips.
    centre = (-991.91, 285.28)
    prev = []
    for k, (r, h) in enumerate(
        ((0.21, 0.031), (0.30, 0.085), (0.23, 0.14), (0.13, 0.155))
    ):
        ring = [
            (
                centre[0] + r * cos(i * pi / 6),
                centre[1] + 0.68 * r * sin(i * pi / 6),
                PARK[2] + 0.002 + h + 0.019 * sin(i * 4.9 + k),
            )
            for i in range(12)
        ]
        if k:
            s.mesh(
                prev + ring,
                [(i, (i + 1) % 12, (i + 1) % 12 + 12, i + 12) for i in range(12)],
                ("ec9ca6", "d67d91", "eba9b7", "bd6479")[k],
            )
        prev = ring
    s.mesh(ring, [tuple(range(12))], "8a475d")
