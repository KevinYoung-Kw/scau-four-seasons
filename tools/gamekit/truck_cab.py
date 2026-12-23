# SPDX-License-Identifier: MIT
"""Short cab with hinged doors, split mirrors and a glazed wrap-around screen."""

from math import cos, pi, sin, tau

import truck_interior
from huashan_delivery import BLUE, EDGE, FRONT, NAVY, TYRE, plate

DARK = "252c36"
SEAL = "171e28"
CHROME = "c0ced9"
WATER = "90adbc"
LIP = "386fbc"


def face(v, pts, colour):
    v.scene.mesh(pts, [tuple(range(len(pts)))], colour)


def loft(v, rings, colors, caps=True):
    n = len(rings[0])
    for a, b, col in zip(rings, rings[1:], colors):
        v.scene.mesh(
            a + b, [(j, (j + 1) % n, (j + 1) % n + n, j + n) for j in range(n)], col
        )
    if caps:
        face(v, rings[0][::-1], colors[0])
        face(v, rings[-1], colors[-1])


def profile(v, x, y, z, w, d, h, col, r=0.02):
    r = min(r, w * 0.46, h * 0.46)

    def points(k, off):
        return [
            (
                x + u * (w / 2 - r) + cos(a * pi / 6) * (r - off),
                y + k,
                z + t * (h / 2 - r) + sin(a * pi / 6) * (r - off),
            )
            for u, t, base in ((1, 1, 0), (-1, 1, 3), (-1, -1, 6), (1, -1, 9))
            for a in range(base, base + 4)
        ]

    e = min(r * 0.51, d * 0.29)
    loft(
        v,
        [
            points(d / 2, e),
            points(d / 2 - e, 0),
            points(-d / 2 + e, 0),
            points(-d / 2, e),
        ],
        [col] * 3,
    )


def lens(v, x, y, z, diameter, palette):
    def ring(r, d):
        return [
            (
                x + diameter * r * 0.5 * cos(i * tau / 24),
                y + d,
                z + diameter * r * 0.5 * sin(i * tau / 24),
            )
            for i in range(24)
        ]

    rings = [
        ring(r, d)
        for r, d in (
            (1, 0),
            (0.91, 0.008),
            (0.74, 0.009),
            (0.66, 0.002),
            (0.49, 0.011),
            (0.23, 0.015),
        )
    ]
    loft(v, rings, palette, False)
    face(v, rings[-1], palette[-1])


def cap(v):
    # Constant panel splits allow the windscreen and door apertures to stay open.
    def rim(z, w, rear, front):
        r = min(0.149, (front - rear) / 3)
        return [
            (x, y, z)
            for x, y in (
                (-w + 0.072, rear),
                (w - 0.072, rear),
                (w, rear + 0.072),
                (w, front - r),
                (w - 0.011, front - r * 0.62),
                (w - 0.045, front - r * 0.263),
                (w - 0.099, front - r * 0.064),
                (w - 0.169, front),
                (-w + 0.169, front),
                (-w + 0.099, front - r * 0.064),
                (-w + 0.045, front - r * 0.263),
                (-w + 0.011, front - r * 0.62),
                (-w, front - r),
                (-w, rear + 0.072),
            )
        ]

    rings = [
        rim(*s)
        for s in (
            (2.166, 0.911, 4.234, 5.56),
            (2.199, 0.946, 4.229, 5.612),
            (2.224, 0.946, 4.231, 5.619),
            (2.273, 0.908, 4.261, 5.558),
            (2.317, 0.834, 4.298, 5.438),
            (2.333, 0.721, 4.326, 5.357),
        )
    ]
    loft(v, rings, [NAVY, LIP, BLUE, BLUE, EDGE])
    # Pressed aerodynamic deflector with a curved leading edge and two returns.
    rings = [
        rim(*s)
        for s in (
            (2.312, 0.79, 4.25, 5.413),
            (2.376, 0.787, 4.251, 5.36),
            (2.475, 0.777, 4.248, 5.241),
            (2.582, 0.763, 4.241, 5.065),
            (2.68, 0.748, 4.24, 4.858),
            (2.753, 0.73, 4.24, 4.596),
            (2.785, 0.697, 4.241, 4.438),
        )
    ]
    loft(v, rings, [BLUE, BLUE, "295da5", "2a60a6", "3366ac", EDGE])
    v.box(0, 4.264, 1.515, 1.791, 0.07, 1.332, BLUE)
    v.box(0, 4.305, 1.537, 1.732, 0.029, 1.29, "737c80")
    for s in [-1, 1]:
        v.box(s * 0.894, 4.315, 1.514, 0.079, 0.147, 1.342, BLUE)
        profile(v, s * 0.704, 5.592, 2.247, 0.118, 0.041, 0.041, "ffa43c", 0.017)
        v.box(s * 0.456, 5.386, 2.149, 0.517, 0.092, 0.054, "b2afb0")
    v.box(0, 5.301, 2.134, 0.035, 0.062, 0.157, SEAL)
    profile(v, 0, 5.304, 2.05, 0.266, 0.04, 0.081, DARK)
    profile(v, 0, 5.278, 2.05, 0.244, 0.017, 0.066, "8095a3")


def windscreen(v):
    def p(t, h):
        return (
            t * (0.91 - 0.04 * h),
            5.786 - 0.23 * h - 0.119 * t**6,
            1.395 + 0.78 * h + 0.017 * t * t,
        )

    for s in (-1, 1):
        v.beam(p(s, 0), p(s, 1), 0.095, 0.099, BLUE)
        v.beam(p(s * 0.95, 0), p(s * 0.95, 1), 0.063, 0.061, SEAL)
    # Vertices across the arc also locate the wiper blades, cowl and seal.
    for i in range(-8, 8):
        a, b = i / 8, (i + 1) / 8
        v.part("glassFront")
        face(v, [p(a, 0), p(a, 1), p(b, 1), p(b, 0)], WATER)
        v.part("body")
        for h in (0, 1):
            v.beam(p(a, h), p(b, h), 0.046, 0.046, SEAL)
        v.beam(p(a, 0.045), p(b, 0.045), 0.024, 0.054, DARK)
        v.beam(p(a, 0.969), p(b, 0.969), 0.037, 0.04, "343e48")
    for t in (-0.42, 0.421):

        def mount(a, h, off, t=t):
            x, y, z = p(t + a, h)
            return x, y + off, z

        v.beam(
            mount(0.28, 0.012, 0.039), mount(0.024, 0.087, 0.052), 0.019, 0.021, SEAL
        )
        v.beam(
            mount(0.22, 0.025, 0.041), mount(0.025, 0.068, 0.051), 0.012, 0.011, DARK
        )
        for i in range(-3, 3):
            a, b = i * 0.099, (i + 1) * 0.099
            v.beam(
                mount(a, 0.099 - 0.056 * a, 0.046),
                mount(b, 0.099 - 0.056 * b, 0.046),
                0.02,
                0.019,
                "171b22",
            )
        v.box(*mount(0.285, 0.019, 0.04), 0.039, 0.038, 0.028, DARK)


def nose(v):
    # Rounded cab-over front panel, upper air intake and pressed bumper corners.
    def rim(z, w, y, rear):
        return [
            (x, d, z)
            for x, d in (
                (-w, rear),
                (w, rear),
                (w, y - 0.166),
                (w - 0.016, y - 0.104),
                (w - 0.055, y - 0.052),
                (w - 0.111, y - 0.014),
                (w - 0.19, y),
                (-w + 0.19, y),
                (-w + 0.111, y - 0.014),
                (-w + 0.055, y - 0.052),
                (-w + 0.016, y - 0.104),
                (-w, y - 0.166),
            )
        ]

    loft(
        v,
        [
            rim(*a)
            for a in (
                (0.369, 0.898, 5.804, 5.557),
                (0.397, 0.945, 5.844, 5.546),
                (0.438, 0.965, 5.856, 5.55),
                (0.655, 0.972, 5.852, 5.532),
                (0.704, 0.966, 5.83, 5.519),
                (0.723, 0.945, 5.813, 5.502),
            )
        ],
        [SEAL, NAVY, BLUE, LIP, BLUE],
    )
    loft(
        v,
        [
            rim(*a)
            for a in (
                (0.716, 0.924, 5.785, 5.48),
                (0.77, 0.96, 5.816, 5.474),
                (1.18, 0.96, 5.816, 5.469),
                (1.307, 0.946, 5.804, 5.477),
                (1.366, 0.94, 5.795, 5.49),
                (1.407, 0.921, 5.756, 5.503),
            )
        ],
        [NAVY, BLUE, BLUE, LIP, NAVY],
    )
    # Wide two-level slatted grille. Chrome bars taper around the lights.
    profile(v, 0, 5.816, 0.986, 1.147, 0.047, 0.423, SEAL, 0.07)
    profile(v, 0, 5.824, 0.556, 1.211, 0.083, 0.227, "16212c", 0.069)
    for i in range(27):
        v.box((i - 13) * 0.041, 5.841, 0.989, 0.007, 0.01, 0.353, "344250")
    for h in (0.49, 0.532, 0.574, 0.616):
        v.box(0, 5.867, h, 1.101, 0.018, 0.012, "435365")
    for k in range(4):
        h = 0.817 + k * 0.108
        for x, y, w, t, c in (
            (0, 5.848, 0.839, 0.052, "7a8c9d"),
            (0, 5.865, 0.839, 0.027, CHROME),
        ):
            v.box(x, y, h, w, 0.023, t, c)
            for s in [-1, 1]:
                v.beam(
                    (s * 0.417, y, h),
                    (s * (0.519 + 0.014 * k), y - 0.005, h + 0.041),
                    0.023,
                    t,
                    c,
                )
    v.box(0, 5.862, 0.725, 1.646, 0.029, 0.022, NAVY)
    for s in [-1, 1]:
        # Vertical lamp cassette with chrome reflector cups and marker strip.
        x = s * 0.746
        profile(v, x, 5.81, 0.978, 0.328, 0.065, 0.428, SEAL, 0.057)
        profile(v, x, 5.842, 0.984, 0.294, 0.012, 0.387, "9cabb9", 0.05)
        profile(v, x, 5.851, 1.018, 0.268, 0.009, 0.295, "404f5f", 0.05)
        for z, d in ((1.084, 0.137), (0.947, 0.112)):
            lens(
                v,
                s * 0.725,
                5.861,
                z,
                d,
                [CHROME, "8292a3", "486277", "c0deec", "def1fa"],
            )
        v.part("headlamp")
        for z in (1.084, 0.947):
            profile(v, s * 0.725, 5.877, z, 0.046, 0.007, 0.037, "fff9d9", 0.016)
        profile(v, s * 0.853, 5.86, 1.017, 0.024, 0.009, 0.246, "ecf7ff", 0.009)
        profile(v, s * 0.736, 5.873, 0.534, 0.148, 0.014, 0.065, "c9e3f8", 0.022)
        v.part("signal")
        profile(v, s * 0.743, 5.85, 0.826, 0.226, 0.009, 0.05, "f29a30", 0.016)
        v.part("body")
        for j in range(6):
            v.box(s * (0.655 + j * 0.035), 5.856, 0.826, 0.008, 0.005, 0.038, "ffd17b")
        profile(v, s * 0.736, 5.85, 0.534, 0.247, 0.033, 0.151, SEAL, 0.041)
        v.box(s * 0.94, 5.594, 0.994, 0.037, 0.101, 0.041, "ffae42")
        for h in (0.399, 0.639):
            v.box(s * 0.901, 5.415, h - 0.031, 0.268, 0.277, 0.061, "38434d")
            for a in range(7):
                v.box(s * 0.908, 5.309 + a * 0.034, h, 0.199, 0.012, 0.009, "b3bbc0")
    profile(v, 0, 5.847, 1.082, 0.207, 0.052, 0.141, "263c51", 0.066)
    for s in [-1, 1]:
        for z in (1.079, 1.117):
            v.beam((s * 0.065, 5.878, z), (0, 5.878, z - 0.031), 0.01, 0.014, CHROME)
    plate(v, True)
    # Registration recess is raised slightly in front of the lower grille.
    v.box(0, 5.879, 0.561, 0.443, 0.004, 0.139, "bdc8cf")
    v.box(0, 5.883, 0.561, 0.425, 0.004, 0.124, "285798")


def door(v, s):
    label = "L" if s < 0 else "R"
    # Front edge of each door is its hinge line. Keep the glass, external
    # mirrors, weatherstrip and the door card attached during the swing.
    v.part("door" + label)

    def layer(z, w, a, b):
        return [
            (x * s, y, z)
            for x, y in (
                (w - 0.074, a),
                (w - 0.012, a),
                (w, a + 0.026),
                (w, b - 0.025),
                (w - 0.013, b),
                (w - 0.074, b),
            )
        ]

    loft(
        v,
        [
            layer(*a)
            for a in (
                (0.864, 0.927, 4.362, 5.463),
                (0.902, 0.956, 4.353, 5.472),
                (1.12, 0.958, 4.353, 5.472),
                (1.187, 0.953, 4.353, 5.472),
                (1.297, 0.961, 4.353, 5.472),
                (1.334, 0.96, 4.353, 5.472),
                (1.361, 0.938, 4.366, 5.472),
            )
        ],
        [LIP, BLUE, "245697", BLUE, EDGE, BLUE],
    )
    # Detachable lower skirt cut to the front wheel radius.
    for j in range(24):
        a = pi * j / 24
        b = pi * (j + 1) / 24
        pts = [
            (s * 0.944, FRONT + 0.446 * cos(t), TYRE + 0.446 * sin(t)) for t in (a, b)
        ]
        face(v, pts + [(x, y, 0.873) for x, y, z in pts[::-1]], BLUE)
    v.box(0.918 * s, 4.385, 0.654, 0.07, 0.078, 0.432, NAVY)
    v.box(0.918 * s, 5.393, 0.779, 0.07, 0.185, 0.185, BLUE)
    v.box(0.937 * s, 4.904, 0.863, 0.027, 1.073, 0.017, NAVY)

    def at(y, h, dx=0):
        return s * (0.934 - 0.048 * (h - 1.353) + dx), y, h

    shape = [
        (4.387, 1.351),
        (5.462, 1.351),
        (5.462, 1.645),
        (5.359, 2.134),
        (5.319, 2.165),
        (4.396, 2.165),
    ]
    frame = [at(*pt) for pt in shape]
    mid = [
        at(y, h, -0.003)
        for y, h in [
            (4.43, 1.389),
            (5.412, 1.389),
            (5.412, 1.647),
            (5.323, 2.095),
            (5.29, 2.118),
            (4.43, 2.118),
        ]
    ]
    for chain, col, d in [(frame, BLUE, 0.081), (mid, SEAL, 0.031)]:
        for a, b in zip(chain, chain[1:] + chain[:1]):
            v.beam(a, b, d, d, col)
    v.beam(at(5.218, 1.37), at(5.218, 2.119), 0.023, 0.026, DARK)
    v.box(s * 0.963, 4.544, 1.219, 0.019, 0.222, 0.071, "1d304b")
    v.box(s * 0.977, 4.536, 1.237, 0.023, 0.152, 0.024, "505d6a")
    v.box(s * 0.974, 4.633, 1.221, 0.01, 0.019, 0.019, "c4c8c7")
    v.box(s * 0.882, 4.938, 1.121, 0.034, 1.029, 0.429, "565f66")
    v.box(s * 0.856, 4.93, 1.132, 0.031, 0.803, 0.166, "303741")
    v.box(s * 0.835, 4.93, 1.102, 0.086, 0.61, 0.062, "303840")
    v.box(s * 0.827, 5.16, 1.235, 0.028, 0.112, 0.032, CHROME)
    for z in (1.522, 2.074):
        v.beam(at(5.41, z), (s * 1.061, 5.598, z), 0.031, 0.032, DARK)
        v.beam((s * 1.061, 5.598, z), (s * 1.172, 5.582, 1.784), 0.022, 0.026, DARK)
    for h, height in ((1.873, 0.316), (1.626, 0.137)):
        profile(v, s * 1.157, 5.547, h, 0.198, 0.108, height, DARK, 0.042)
        profile(v, s * 1.157, 5.492, h, 0.178, 0.013, height - 0.025, "0e1623", 0.035)
        profile(v, s * 1.157, 5.483, h, 0.162, 0.011, height - 0.041, "889eae", 0.022)
        profile(
            v, s * 1.157, 5.475, h + 0.014, 0.151, 0.005, height * 0.38, "aabccc", 0.02
        )
    v.part("glassDoor" + label)
    face(v, mid[::s], WATER)
    v.part("body")
    v.beam((s * 0.927, 5.494, 1.269), (s * 0.864, 5.375, 2.194), 0.071, 0.062, BLUE)
    face(
        v,
        [
            at(5.45, 1.363),
            at(5.335, 2.172),
            (s * 0.868, 5.426, 2.17),
            (s * 0.917, 5.667, 1.391),
        ],
        BLUE,
    )
    v.box(s * 0.913, 4.344, 1.242, 0.076, 0.035, 0.76, DARK)
    v.box(s * 0.856, 4.306, 0.61, 0.147, 0.126, 0.405, BLUE)


def freight(v):
    # Formed roof skin with regular seam caps, side and corner fittings.
    for i in range(12):
        v.box(0, 0.157 + i * 0.352, 3.397, 2.032, 0.028, 0.006, "6490bc")
    for s in [-1, 1]:
        for z in (0.916, 3.317):
            v.box(s * 1.053, 2.099, z, 0.004, 4.183, 0.021, "7796b3")
            for i in range(25):
                v.box(s * 1.054, 0.121 + i * 0.162, z, 0.002, 0.013, 0.011, "c1cbd6")
        # Fairing corner caps and dark mounting pad underneath the box.
        for y in (0.101, 4.099):
            v.box(s * 1.039, y, 3.357, 0.031, 0.202, 0.075, "6686a6")
            v.box(s * 0.965, y, 0.795, 0.099, 0.162, 0.032, "2d3541")
        for h in (1.574, 2.66):
            v.box(s * 1.02, -0.024, h, 0.06, 0.028, 0.056, "c0c9d2")


def build(v):
    freight(v)
    cap(v)
    windscreen(v)
    nose(v)
    for sign in (-1, 1):
        door(v, sign)
    truck_interior.build(v)
