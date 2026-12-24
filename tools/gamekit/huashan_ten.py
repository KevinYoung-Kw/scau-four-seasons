# SPDX-License-Identifier: MIT
"""South return of No. 11 by the stair to the upper court (clip 5)."""

from math import cos, pi, sin

from huashan_bank import APRON_BED, PAVING, foot
from huashan_delivery import RUBBER, STEEL, Vehicle
from huashan_scene import BOX

TILE = "e7e3d8"
BRICK = "b57a68"
SASH = "e2e6da"
TRIM = "707b82"
NAVY = "223777"
BLUE = "3257a1"
BAY = 3.932  # centres of the original 614119150 upper window stacks
END = -990.454
# The interactive vehicle needs room for the rise onto the step as well
# as the seated rider. This is the inside height at the centre of the arch.
CANOPY_HEIGHT = 2.065


def opening(s, x):
    # Two transoms over four lower lights. The sill sits slightly proud
    # of the iron grille and the glass is set back behind the sash.
    s.box((x, 300.704, 4.172), (3.042, 0.071, 1.566), "884d40")
    s.box((x, 300.655, 4.169), (2.931, 0.063, 1.478), SASH)
    s.box((x, 300.599, 3.404), (3.057, 0.198, 0.068), TILE)
    for n, z, h in ((2, 4.642, 0.407), (4, 3.946, 0.908)):
        pitch = 2.868 / n
        for j in range(n):
            u = x + (j - (n - 1) / 2) * pitch
            s.box(
                (u, 300.618, z),
                (pitch - 0.049, 0.021, h),
                ("c6e4ed", "cce7eb", "cce2e3", "bddde6")[j],
            )
    for i in range(20):
        u = x + (i - 9.5) * 0.14
        s.box((u, 300.571, 3.941), (0.011, 0.019, 0.935), "96a7ab")
    s.box((x, 300.563, 3.953), (2.88, 0.018, 0.019), "98a7aa")


def condenser(s, x):
    # Front-facing fan and wire guard below the sill, with a short
    # insulated line turning back into the masonry on the right.
    z = 2.965
    s.box((x, 300.477, z), (0.989, 0.363, 0.721), "d6d9d4")
    s.box((x + 0.361, 300.287, z + 0.211), (0.152, 0.023, 0.066), "548fb6")
    for side in (-1, 1):
        u = x + side * 0.367
        s.box((u, 300.456, z - 0.386), (0.05, 0.454, 0.05), TRIM)
        s.beam((u, 300.254, z - 0.408), (u, 300.67, z - 0.613), 0.033, 0.033, TRIM)
    s.beam(
        (x + 0.49, 300.493, z - 0.166),
        (x + 0.585, 300.493, z - 0.166),
        0.042,
        0.052,
        TILE,
    )
    s.beam(
        (x + 0.585, 300.493, z - 0.166),
        (x + 0.786, 300.705, z + 0.206),
        0.042,
        0.052,
        TILE,
    )

    def ring(r, y):
        return [
            (x - 0.12 + r * cos(k * pi / 12), y, z + r * sin(k * pi / 12))
            for k in range(24)
        ]

    s.mesh(ring(0.308, 300.284), [tuple(range(24))], "303943")
    for r in (0.085, 0.203, 0.277, 0.306):
        s.mesh(
            ring(r, 300.269) + ring(r - 0.009, 300.269),
            [(i, (i + 1) % 24, 24 + (i + 1) % 24, 24 + i) for i in range(24)],
            "7e8788",
        )
    for i in range(6):
        a = i * pi / 3
        s.mesh(
            [
                (x - 0.12 + r * cos(a + b), 300.277, z + r * sin(a + b))
                for r, b in ((0.068, 0), (0.263, 0.222), (0.27, 0.68), (0.113, 0.423))
            ],
            [(0, 1, 2, 3)],
            "535f69",
        )
        s.beam(
            (x - 0.12, 300.263, z),
            (x - 0.12 + 0.299 * cos(a), 300.263, z + 0.299 * sin(a)),
            0.009,
            0.009,
            TRIM,
        )
    s.mesh(ring(0.042, 300.255), [tuple(range(24))], "899496")


def facade(s):
    # The native sill line and white tile band come down to 5.26 m.
    # Match the last seven upper bays; the west bank hides the eighth.
    west = END - 6.5 * BAY
    east = -988.604
    mid = (west + east) / 2
    width = east - west
    # Keep the native header elevation. Continue the brickwork and its
    # collider under the lowered apron instead of leaving an open sill.
    base = APRON_BED - 0.04
    s.box((mid, 300.939, (5.7025 + base) / 2), (width, 0.454, 5.7025 - base), BRICK)
    s.box((mid, 300.623, 5.457), (width, 0.228, 0.359), TILE)
    s.box((mid, 300.497, 5.481), (width, 0.039, 0.106), "96a69d")
    s.box((mid, 300.611, 5.206), (width, 0.201, 0.127), "956454")
    s.barriers.append(
        ((mid, 300.867, (5.67 + base) / 2), (width, 0.305, 5.67 - base), 0)
    )
    # Continue the same masonry and ceramic apron around the buried
    # western bays. The hillside masks the lower part of the wall.
    left = -1035.61
    span = west - left
    s.box(((left + west) / 2, 300.932, 2.4125), (span, 0.414, 6.225), BRICK)
    s.box(((left + west) / 2, 300.623, 5.457), (span, 0.228, 0.359), TILE)
    s.box(((left + west) / 2, 300.497, 5.481), (span, 0.039, 0.106), "96a69d")
    s.barriers.append((((left + west) / 2, 300.932, 2.4125), (span, 0.414, 6.225), 0))
    for i in range(12):
        x = END - i * BAY
        opening(s, x)
        if i in (0, 2, 4, 6):
            condenser(s, x - 0.379)
        u = x - BAY / 2
        for offset in (-0.172, 0.167):
            drain = foot(u + offset) + 0.05
            s.cylinder(
                (u + offset, 300.61, (5.214 + drain) / 2),
                0.048,
                5.214 - drain,
                "dad6cb",
                10,
            )
            for z in (drain + 0.32, 2.11, 3.46, 4.938):
                s.cylinder((u + offset, 300.61, z), 0.06, 0.052, "b8b5ab", 10)
    # Small ceramic squares around the corner at the stair toe.
    # Cover the end of the gable up to the sloping cheek. Keep all
    # ceramic joints on the exposed face of the return.
    pier = (-988.772, 300.841, (5.6785 + base) / 2)
    section = (0.722, 0.746, 5.6785 - base)
    s.box(pier, section, TILE)
    # The corner projects 24 cm in front of the original wall, beside the
    # first flight. Model the actual return, with no box over the stairs.
    s.barriers.append((pier, section, 0))
    for i in range(6):
        s.box(
            (-989.031 + i * 0.108, 300.466, (5.365 + base) / 2),
            (0.006, 0.006, 5.365 - base),
            "bcbab3",
        )
    for i in range(-15, 33):
        s.box((-988.772, 300.466, 1.871 + i * 0.108), (0.718, 0.006, 0.006), "bcbab3")


class Parked(Vehicle):
    """Local +v points forward. Fit the chassis to the wheel contact points."""

    def __init__(
        self, s, x, y, yaw, *, floor=None, front=0.51, rear=-0.49, half_track=0
    ):
        super().__init__(s, x, y, yaw)
        self.pitch = self.roll = 0
        self.normal_height = 1
        if floor is not None:
            self.z = floor
            return

        def surface(u, v):
            return (
                s.ground(x + self.c * u - self.s * v, y + self.s * u + self.c * v)
                + PAVING
            )

        left = surface(-half_track, rear)
        right = surface(half_track, rear) if half_track else left
        axle = (left + right) / 2
        self.pitch = (surface(0, front) - axle) / (front - rear)
        if half_track:
            self.roll = (right - left) / (2 * half_track)
        self.z = axle - self.pitch * rear
        self.normal_height = (1 + self.pitch**2 + self.roll**2) ** -0.5

    def at(self, u, v, h):
        # Rise perpendicular to the contact plane on the grade at the bend.
        h *= self.normal_height
        z = self.z + h + self.pitch * v + self.roll * u
        u -= self.roll * h
        v -= self.pitch * h
        return (
            self.x + self.c * u - self.s * v,
            self.y + self.s * u + self.c * v,
            z,
        )

    def box(self, x, y, z, w, d, h, color):
        # The sides and the bed must follow the same grade as both axles.
        self.scene.mesh(
            [
                self.at(x + u * w / 2, y + v * d / 2, z + k * h / 2)
                for k in (-1, 1)
                for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))
            ],
            BOX,
            color,
        )

    def shell(self, color, *levels, offset=0):
        """Connected octagonal sections (height, fore/aft, width, length)."""
        perimeter = (
            (-0.66, -1),
            (0.66, -1),
            (1, -0.59),
            (1, 0.57),
            (0.59, 1),
            (-0.59, 1),
            (-1, 0.57),
            (-1, -0.59),
        )
        vertices = [
            self.at(offset + u * w / 2, y + v * d / 2, z)
            for z, y, w, d in levels
            for u, v in perimeter
        ]
        last = len(vertices) - 8
        faces = [tuple(reversed(range(8))), tuple(range(last, last + 8))]
        for base in range(0, last, 8):
            for i in range(8):
                a, b = base + i, base + (i + 1) % 8
                faces.append((a, b, b + 8, a + 8))
        self.scene.mesh(vertices, faces, color)

    def spoke_wheel(self, y, r, width, detail=True, motor=False):
        # A clear opening between alloy rim and hub is visible in clip 4.
        n = 16 if detail else 12
        circle = [(cos(k * 2 * pi / n), sin(k * 2 * pi / n)) for k in range(n)]
        faces = [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]

        def ring(x, scale):
            return [
                self.at(x * width, y + r * scale * c, r + r * scale * s)
                for c, s in circle
            ]

        def band(a, b, color, facing=1):
            self.scene.mesh(a + b if facing > 0 else b + a, faces, color)

        band(ring(-0.35, 1), ring(0.35, 1), "202127")
        for sign in (-1, 1):
            inner = ring(sign * 0.47, 0.71)
            band(ring(sign * 0.35, 1), inner, RUBBER, sign)
            if not detail:
                self.scene.mesh(inner, [tuple(range(n))[::sign]], "525861")
                continue
            lip = ring(sign * 0.31, 0.645)
            band(inner, lip, STEEL, sign)
            hub = ring(sign * 0.53, 0.412 if motor else 0.204)
            self.scene.mesh(
                hub, [tuple(range(n))[::sign]], "474b54" if motor else STEEL
            )
        if detail:
            band(ring(0.31, 0.645), ring(-0.31, 0.645), "494d52")
            band(
                ring(-0.53, 0.412 if motor else 0.204),
                ring(0.53, 0.412 if motor else 0.204),
                "33363d",
            )
            for i in range(5):
                a = i * 2 * pi / 5
                self.beam(
                    (0, y, r),
                    (0, y + r * 0.69 * cos(a), r + r * 0.69 * sin(a)),
                    0.018,
                    0.025,
                    "626773",
                )

    def fender(self, y, radius, half_width, paint):
        # Fold the two cheeks down beside the tyre.
        points = []
        for i in range(9):
            a = pi * (0.14 + 0.77 * i / 8)
            for w, extra in ((-1, -0.015), (-0.79, 0.026), (0.79, 0.026), (1, -0.015)):
                points.append(
                    self.at(
                        w * half_width,
                        y + (radius + extra) * cos(a),
                        radius + (radius + extra) * sin(a),
                    )
                )
        faces = [(i, i + 4, i + 5, i + 1) for i in range(32) if i % 4 != 3]
        self.scene.mesh(points, faces, paint)


def basket(v, helmet, covered=False):
    # Shallow, open wire basket forward of the lamp stalk.
    for sign in (-1, 1):
        v.beam(
            (sign * 0.09, 0.477, 0.601), (sign * 0.066, 0.369, 0.735), 0.021, 0.02, TRIM
        )
    if covered:
        v.shell("aea99d", (0.592, 0.574, 0.295, 0.221), (0.77, 0.574, 0.388, 0.317))
        v.shell("57565b", (0.77, 0.574, 0.398, 0.323), (0.787, 0.574, 0.398, 0.323))
        v.shell("ddd9cf", (0.787, 0.574, 0.397, 0.325), (0.814, 0.571, 0.313, 0.263))
        return
    v.box(0, 0.574, 0.597, 0.292, 0.222, 0.019, "24252a")
    for level in (0.69, 0.787):
        w = 0.178 if level > 0.7 else 0.164
        d = 0.137 if level > 0.7 else 0.123
        for sign in (-1, 1):
            v.box(sign * w, 0.574, level, 0.014, 2 * d, 0.016, RUBBER)
            v.box(0, 0.574 + sign * d, level, 2 * w, 0.014, 0.016, RUBBER)
    for i in range(-2, 3):
        v.beam((0.071 * i, 0.68, 0.599), (0.088 * i, 0.712, 0.79), 0.013, 0.013, RUBBER)
    for sign in (-1, 1):
        for i in (-1, 0):
            v.beam(
                (0.142 * sign, 0.574 + 0.108 * i, 0.599),
                (0.177 * sign, 0.574 + 0.137 * i, 0.79),
                0.012,
                0.013,
                RUBBER,
            )
    if helmet:
        v.shell(
            "e9b528",
            (0.606, 0.57, 0.18, 0.149),
            (0.768, 0.57, 0.247, 0.238),
            (0.83, 0.57, 0.191, 0.183),
            (0.857, 0.57, 0.086, 0.103),
        )


def bike(v, paint, *, private=False, slim=False, detail=True, covered=False):
    r = 0.224
    for y in (-0.49, 0.51):
        v.spoke_wheel(y, r, 0.079 if slim else 0.094, detail, motor=y < 0)
        if detail:
            v.fender(y, r, 0.068, paint if y > 0 else RUBBER)
    # Tapered battery casing below a rounded single saddle. The longer
    # two-seater against the wall has a wider tail and a pillion rest.
    w = 0.242 if slim else 0.327
    length = 0.586 if private and not slim else 0.409
    center = -0.362 if private and not slim else -0.31
    v.shell(
        "2c2f39",
        (0.165, 0.006, 0.235, 0.547),
        (0.22, -0.009, 0.309, 0.534),
        (0.25, -0.009, 0.298, 0.532),
    )
    v.shell(
        paint,
        (0.204, -0.157, w * 0.65, 0.19),
        (0.31, -0.207, w * 0.88, 0.285),
        (0.611, center, w, length),
    )
    v.shell(
        "b17d75" if covered else "272731",
        (0.609, center, w, length),
        (0.66, center, w + 0.013, length + 0.036),
        (0.709, center - 0.008, w * 0.81, length - 0.058),
    )
    v.shell(
        paint,
        (0.217, 0.209, 0.162, 0.094),
        (0.334, 0.229, 0.192, 0.122),
        (0.715, 0.355, 0.205, 0.147),
        (0.856, 0.314, 0.169, 0.109),
    )
    v.shell(
        paint,
        (0.829, 0.312, 0.164, 0.095),
        (0.921, 0.321, 0.243, 0.163),
        (0.981, 0.305, 0.188, 0.112),
    )
    if covered:
        # The pale bike just beyond the top landing has a round headlight.
        headlight(v, 0.921, 0.393, 0.60)
    else:
        v.box(0, 0.398, 0.921, 0.152, 0.02, 0.066, "ede8d6")
    v.box(0, 0.306, 0.987, 0.141, 0.087, 0.022, "202328")
    for sign in (-1, 1):
        x = sign * 0.065
        v.beam((x, 0.51, r), (x, 0.336, 0.76), 0.029, 0.029, STEEL)
        v.beam((x, -0.49, r), (x, -0.13, 0.221), 0.035, 0.042, RUBBER)
        v.beam((x, -0.49, r), (x, -0.324, 0.533), 0.024, 0.024, TRIM)
        v.beam((0, 0.309, 0.95), (sign * 0.205, 0.235, 1.019), 0.025, 0.025, TRIM)
        v.beam(
            (sign * 0.201, 0.237, 1.018),
            (sign * 0.325, 0.204, 1.023),
            0.036,
            0.035,
            RUBBER,
        )
        if detail:
            v.beam(
                (sign * 0.187, 0.265, 1.013),
                (sign * 0.302, 0.269, 0.989),
                0.013,
                0.014,
                STEEL,
            )
            v.beam(
                (x, -0.175, 0.229), (0.136 * sign, -0.271, 0.011), 0.017, 0.019, TRIM
            )
    if detail:
        basket(v, not private and paint in ("e8b323", "eac542", "42a5ce"), covered)
        # A narrow mud flap carries a small lamp and blank registration plate.
        v.beam((0, -0.474, 0.584), (0, -0.737, 0.336), 0.167, 0.027, "303038")
        v.box(0, -0.666, 0.431, 0.147, 0.048, 0.044, "cb2930")
        v.box(0, -0.741, 0.367, 0.155, 0.012, 0.081, "dedfd2")
    if private:
        for sign in (-1, 1):
            v.beam(
                (0.09 * sign, -0.365, 0.54),
                (0.081 * sign, -0.62, 0.871),
                0.018,
                0.02,
                RUBBER,
            )
        v.shell(
            paint if covered else RUBBER,
            (0.803, -0.604, 0.201, 0.054),
            (0.919, -0.64, 0.227, 0.066),
        )
        if slim:
            v.box(0, -0.664, 0.865, 0.169, 0.024, 0.099, "d4d6c8")
        v.scene.barriers.append((v.at(0, 0, 0.509), (0.44, 1.398, 1.018), v.yaw))


def trike(v, section=None):
    """Use the same survey for a parked illustration and the articulated vehicle."""
    live = section is not None
    # Clear the driver's full seated pose and the brow of the camera.
    lift = CANOPY_HEIGHT - 1.785 if live else 0
    if not live:

        def section(_):
            pass

    section("front")
    # Front fork and round headlamp face downhill. The open-sided blue
    # bed and tubular rails sit behind the rider under the canvas hood.
    v.spoke_wheel(0.936, 0.28, 0.081)
    section("steering")
    v.fender(0.936, 0.28, 0.078, BLUE)
    section("frame")
    v.box(0, -0.555, 0.479, 0.801, 1.412, 0.102, NAVY)
    v.box(0, -0.555, 0.596, 1.042, 1.412, 0.049, NAVY)
    v.box(0, 0.332, 0.26, 0.612, 0.619, 0.063, BLUE)
    v.box(0, -0.613, 0.301, 0.979, 0.128, 0.139, RUBBER)
    v.shell(BLUE, (0.287, 0.229, 0.657, 0.323), (0.742, 0.203, 0.725, 0.415))
    v.shell(
        "202332",
        (0.733, 0.209, 0.739, 0.433),
        (0.787, 0.213, 0.741, 0.448),
        (0.825, 0.21, 0.678, 0.388),
    )
    v.box(0, 0.08, 0.915, 0.711, 0.067, 0.244, RUBBER)
    section("steering")
    v.box(0, 0.646, 1.104, 0.699, 0.034, 0.031, STEEL)
    for i in (-1, 1):
        section("frame")
        # Two blue guard rails in front of the pale hanging splash guards.
        v.beam(
            (0.269 * i, 0.642, 0.215), (0.269 * i, 0.727, 0.621), 0.196, 0.019, "b8b8b4"
        )
        for h in (0.407, 0.558):
            v.box(0.284 * i, 0.739, h, 0.356, 0.047, 0.046, BLUE)
            v.beam((0.455 * i, 0.739, h), (0.455 * i, 0.52, h), 0.04, 0.042, NAVY)
        v.box(0.452 * i, 0.519, 0.491, 0.036, 0.036, 0.172, NAVY)
        v.beam((0.45 * i, 0.616, 0.471), (0.257 * i, 0.614, 0.254), 0.034, 0.043, BLUE)
        v.beam((0.45 * i, 0.616, 0.471), (0.45 * i, -0.302, 0.491), 0.045, 0.047, NAVY)
        v.beam(
            (0.359 * i, 0.461, 0.663), (0.359 * i, 0.499, 0.475), 0.027, 0.026, STEEL
        )
        section("steering")
        v.box(0.329 * i, 0.642, 1.104, 0.138, 0.069, 0.063, "191b22")
        section("wheelRL" if i < 0 else "wheelRR")
        v.wheel(0.488 * i, -0.69, 0.282, 0.113)
        section("frame")
        v.box(0.484 * i, -0.69, 0.585, 0.198, 0.581, 0.03, BLUE)
        v.box(0.49 * i, -0.593, 0.717, 0.041, 1.331, 0.245, BLUE)
        for z in (0.638, 0.799):
            v.box(0.516 * i, -0.593, z, 0.03, 1.352, 0.041, NAVY)
        for j in range(4):
            v.box(0.535 * i, -1.204 + j * 0.41, 0.719, 0.03, 0.04, 0.158, BLUE)
        v.box(0.513 * i, -0.809, 0.954, 0.025, 0.94, 0.024, "b8bebf")
        for y in (-1.25, -0.813, -0.377):
            v.box(0.51 * i, y, 0.877, 0.024, 0.024, 0.177, STEEL)
        for y in (-0.302, 0.616):
            v.beam(
                (0.45 * i, y, 0.471),
                (0.499 * i, y, 1.68 + lift),
                0.022,
                0.023,
                "bbc0bd",
            )
        section("steering")
        v.beam(
            (0.073 * i, 0.936, 0.271), (0.079 * i, 0.631, 1.117), 0.035, 0.045, "bbc0bd"
        )
        section("frame")
        if not live:
            v.beam(
                (0.051 * i, 0.917, 0.243), (0.215 * i, 0.512, 0.276), 0.042, 0.04, NAVY
            )
        v.beam(
            (0.413 * i, -0.094, 0.75), (0.383 * i, 0.404, 0.692), 0.037, 0.038, STEEL
        )
    section("tailgate")
    v.box(0, -1.255, 0.687, 1.039, 0.057, 0.279, BLUE)
    section("steering")
    headlight(v, 0.901, 0.767, 1, section)
    section("frame")

    for y in (-0.285, 0.599):
        if live:
            # The two hoops follow the fabric, not a straight crossbar
            # through the driver's forehead when stepping up to the cab.
            def hoop(j, y=y):
                a = j / 5.0
                return 0.554 * a, y, CANOPY_HEIGHT - 0.121 * a * a - 0.016

            for j in range(-5, 5):
                v.beam(hoop(j), hoop(j + 1), 0.024, 0.021, TRIM)
        else:
            v.box(0, y, 1.553, 1.015, 0.038, 0.032, "b1b4a1")
            v.box(0, y, 1.669, 1.015, 0.027, 0.024, TRIM)
    # An arched tarpaulin over the saddle, with a short overhang.
    sides = 10
    rim = []
    for y in (-0.656, 0.733):
        for i in range(sides + 1):
            a = i / sides * 2 - 1
            rim.append(v.at(0.554 * a, y, 1.785 + lift - 0.121 * a * a))
    for i in range(sides):
        j = i + sides + 1
        v.scene.mesh(rim, [(i, i + 1, j + 1, j), (j, j + 1, i + 1, i)], "566148")
    for sign in (-1, 1):
        v.box(0.554 * sign, 0.0385, 1.612 + lift, 0.019, 1.389, 0.111, "424933")
    if live:
        # The usable cargo bay starts empty. Bags can be loaded by players.
        return
    # Folded canvas and soft bundles in the front half of the bed.
    v.shell(
        "77816b",
        (0.618, -0.321, 0.812, 0.174),
        (1.223, -0.297, 0.89, 0.212),
        (1.562, -0.306, 0.84, 0.116),
    )
    v.box(0, -0.2, 1.202, 0.338, 0.041, 0.358, "aa303b")
    v.box(0, -0.172, 1.026, 0.846, 0.031, 0.024, NAVY)
    for side in (-1, 1):
        v.shell(
            "86907b",
            (0.62, -0.691, 0.277, 0.579),
            (0.912, -0.659, 0.304, 0.573),
            (1.13, -0.664, 0.263, 0.545),
            (1.17, -0.629, 0.193, 0.475),
            offset=side * 0.314,
        )
        v.shell(
            NAVY,
            (0.91, -0.659, 0.318, 0.589),
            (0.951, -0.659, 0.312, 0.582),
            offset=side * 0.314,
        )
    v.scene.barriers.append((v.at(0, -0.071, 0.845), (1.117, 2.422, 1.69), v.yaw))


def headlight(v, z, y, scale, section=None):
    # Recessed reflector, silver rim and lens on the steering column.
    def lens(radius, offset):
        r = radius * scale
        return [
            v.at(r * cos(i * pi / 9), y + offset * scale, z + r * sin(i * pi / 9))
            for i in range(18)
        ]

    back = lens(0.064, -0.082)
    v.scene.mesh(back, [tuple(range(18))], TRIM)
    for radius, depth, color in (
        (0.116, 0.016, "323641"),
        (0.116, 0.077, "989d9e"),
        (0.095, 0.086, "c4c4b9"),
        (0.079, 0.097, "dccda5"),
    ):
        face = lens(radius, depth)
        v.scene.mesh(
            back + face,
            [(i, i + 18, (i + 1) % 18 + 18, (i + 1) % 18) for i in range(18)],
            color,
        )
        back = face
    if section:
        section("headlamp")
    v.scene.mesh(back, [tuple(reversed(range(18)))], "f8ecd6")


def build(s):
    facade(s)
    # Clip 5, 00:07–00:11. The headlamp faces down the approach. Leave
    # the passage on the east between the cargo bed and the grass edge.
    cargo = Parked(
        s, -989.92, 295.75, pi - 0.30, front=0.936, rear=-0.69, half_track=0.488
    )
    if not cargo.park("canopy", "hsCanopyTrike", BLUE):
        trike(cargo)
    for key, x, y, yaw, paint, style in [
        ("wall-west", -990.8, 299.51, -0.16, "272934", {}),
        ("wall-east", -989.57, 299.5, 0.06, "34323a", {"slim": True}),
        # The light-grey bike beside the chevron post at 00:24.
        ("crest", -984.6, 311.04, pi - 0.36, "d1cec6", {"covered": True}),
    ]:
        v = Parked(s, x, y, yaw)
        if not v.park(key, "moped", paint):
            bike(v, paint, private=True, **style)
