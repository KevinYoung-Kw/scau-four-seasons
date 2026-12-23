# SPDX-License-Identifier: MIT
"""Running gear for the No. 9 loading bay truck, in metres from the box doors.

Tyres, their steel wheels and fasteners rotate together. The mudguards, leaf
springs, brake drums and load-bearing frame stay with the body. The two tyres
on one rear half-shaft share a wheel node.
"""

from math import cos, pi, sin, tau

from huashan_delivery import BOX, FRONT, REAR, TYRE, UNDERSIDE, WIDTH, plate

FRAME = "363d45"
BLACK = "1c2025"
STEEL = "98a4ae"
RIM = "bcc4c9"
RUBBER = "27282c"
N = 36  # Divisible by six, so the punched disc joins the rim without gaps.
RAIL_X = 0.402
RAIL_TOP = 0.728
BEARER_BASE = UNDERSIDE - 0.114
GUARD_MOUNTS = (2.164, 3.037, 3.89)


def _strip(v, a, b, colour, side=1):
    n = len(a)
    faces = [(i, j, j + n, i + n)[::side] for i in range(n) for j in ((i + 1) % n,)]
    v.scene.mesh(a + b, faces, colour)


def _cap(v, ring, colour, side=1):
    v.scene.mesh(ring, [tuple(range(len(ring)))[::side]], colour)


def _ring(v, x, y, z, radius, n=N):
    return [
        v.at(x, y + radius * cos(i * tau / n), z + radius * sin(i * tau / n))
        for i in range(n)
    ]


def _spin(v, side, y, profile, n=N, close=False):
    """Turn an (outward distance, radius, band finish) profile about the axle."""
    previous = None
    for x, r, colour in profile:
        ring = _ring(v, side * x, y, TYRE, r, n)
        if previous is not None:
            _strip(v, previous, ring, colour, side)
        elif close:
            _cap(v, ring, colour, -side)
        previous = ring
    if close:
        _cap(v, previous, colour, side)


def _tyre(v, side, x, y, width):
    half = width / 2
    # Rounded shoulders and two continuous recessed grooves between the ribs.
    profile = [
        (-0.93, 0.214, BLACK),
        (-1.00, 0.284, RUBBER),
        (-0.96, 0.340, RUBBER),
        (-0.80, 0.365, "303136"),
        (-0.68, TYRE, "26272a"),
    ]
    for channel in (-0.24, 0.24):
        profile.extend(
            (
                (channel - 0.05, TYRE, "212329"),
                (channel, TYRE - 0.011, "0e1014"),
                (channel + 0.05, TYRE, BLACK),
            )
        )
    profile.extend(
        (
            (0.68, TYRE, "212329"),
            (0.80, 0.365, "26272a"),
            (0.96, 0.340, "303136"),
            (1.00, 0.292, RUBBER),
            (1.00, 0.266, "2d2e32"),
            (0.93, 0.214, RUBBER),
            (-0.93, 0.214, BLACK),
        )
    )
    _spin(v, side, y, [(x + half * u, r, c) for u, r, c in profile])


def _disc(v, side, y, depth):
    # Six real cooling apertures pressed into the steel centre. Match the 6
    # segments on each arc of the rim and leave a visible inner return.
    for j in range(6):
        angle = tau * (j + 0.5) / 6
        sector, lip, bore = [], [], []
        for k in range(14):
            outer = k <= 6
            theta = tau * (j * 6 + (k if outer else 13 - k)) / N
            radius = 0.174 if outer else 0.115
            sector.append(
                v.at(side * depth, y + radius * cos(theta), TYRE + radius * sin(theta))
            )
            t = tau * (k - 3) / 14
            r = 0.146 + 0.021 * cos(t)
            a = angle + 0.264 * sin(t)
            yy, zz = y + r * cos(a), TYRE + r * sin(a)
            lip.append(v.at(side * (depth - 0.003), yy, zz))
            bore.append(v.at(side * (depth - 0.017), yy, zz))
        _strip(v, sector, lip, "a9b4bc", side)
        _strip(v, lip, bore, "545e69", side)

        # Six raised hexagonal wheel nuts with dark washers.
        a = j * tau / 6
        yy = y + 0.089 * cos(a)
        zz = TYRE + 0.089 * sin(a)
        rim = _ring(v, side * (depth + 0.004), yy, zz, 0.021, 6)
        head = _ring(v, side * (depth + 0.026), yy, zz, 0.016, 6)
        _strip(v, rim, head, "687480", side)
        _cap(v, head, RIM, side)


def _wheel(v, side, rear):
    y = REAR if rear else FRONT
    v.part(("wheelR" if rear else "wheelF") + ("L" if side < 0 else "R"))
    if rear:
        _tyre(v, side, 0.693, y, 0.189)
        _tyre(v, side, 0.901, y, 0.189)
        # Inner dual wheel fitted dish-to-dish against the outer one.
        _spin(
            v,
            side,
            y,
            [
                (0.604, 0.214, FRAME),
                (0.612, 0.195, STEEL),
                (0.765, 0.166, "65727a"),
                (0.797, 0.093, FRAME),
                (0.805, 0.214, FRAME),
            ],
            18,
            close=True,
        )
    else:
        _tyre(v, side, 0.857, y, 0.218)

    # A deep well on the rear rims, a proud disc on the steering wheels.
    back, edge, depth = (0.803, 0.994, 0.865) if rear else (0.749, 0.965, 0.942)
    _spin(
        v,
        side,
        y,
        [
            (back, 0.217, FRAME),
            (back + 0.025, 0.196, "4c5358"),
            (edge - 0.027, 0.196, "687380"),
            (edge - 0.010, 0.219, FRAME),
            (edge, 0.217, RIM),
            (edge + 0.002, 0.203, "d0d5d8"),
            (edge - 0.010, 0.195, STEEL),
            (edge - 0.022, 0.186, "59636c"),
            (depth - 0.013, 0.178, "737f87"),
            (depth, 0.174, RIM),
        ],
    )
    _disc(v, side, y, depth)
    _spin(
        v,
        side,
        y,
        [
            (depth, 0.115, STEEL),
            (depth + 0.005, 0.104, RIM),
            (depth + 0.005, 0.067, STEEL),
            (depth + 0.011, 0.062, "5e676e"),
            (depth + (0.069 if rear else 0.026), 0.051, "40484f"),
            (depth + (0.074 if rear else 0.030), 0.045, "747e87"),
        ],
        close=True,
    )


def _fender(v, side, rear):
    y = REAR if rear else FRONT
    lo, hi = (0.571, 1.031) if rear else (0.641, 0.987)
    crown = 0.429 if rear else 0.446

    # Extrude a stepped semicircular mudguard and rolled outer lip.
    def rib(t):
        return [
            v.at(side * x, y + r * cos(t), TYRE + r * sin(t))
            for x, r in (
                (lo, 0.406),
                (hi, 0.406),
                (hi, crown),
                (hi - 0.016, crown),
                (hi - 0.016, crown - 0.009),
                (lo, crown - 0.009),
            )
        ]

    cols = (BLACK, FRAME, "626a71") if rear else ("172032", "193b6c", "497ab8")
    # Split the concave rolled edge at the inside of its lip.
    end = ((0, 1, 4, 5), (1, 2, 3, 4))
    prev = rib(0)
    v.scene.mesh(prev, [face[::-side] for face in end], cols[1])
    for i in range(1, 19):
        current = rib(i * pi / 18)
        for j, col in enumerate((cols[0], cols[1], cols[2], cols[1], cols[1], cols[0])):
            k = (j + 1) % 6
            v.scene.mesh(prev + current, [(j, k, k + 6, j + 6)[::side]], col)
        prev = current
    v.scene.mesh(prev, [face[::side] for face in end], cols[1])
    x = side * (lo + hi) / 2
    v.box(x, y - 0.417, 0.267, hi - lo, 0.021, 0.224, RUBBER)
    v.box(x, y - 0.432, 0.353, hi - lo - 0.016, 0.011, 0.027, "596069")
    v.box(x, y - 0.428, 0.165, hi - lo, 0.007, 0.016, BLACK)
    for a in (lo + 0.034, hi - 0.034):
        v.box(side * a, y - 0.442, 0.353, 0.012, 0.009, 0.012, STEEL)


def _drivetrain(v):
    # Ladder frame, leaf springs and suspended spare.
    for s in (-1, 1):
        x = s * RAIL_X
        v.box(x, 2.91, RAIL_TOP - 0.111, 0.084, 5.636, 0.222, FRAME)
        v.box(x, 2.91, 0.507, 0.114, 5.636, 0.013, "474f59")
        for y, length in ((REAR, 0.577), (FRONT, 0.481)):
            # Shallow bow of the leaf spring and two spring hangers.
            for d in (-1, 1):
                v.beam((x, y, 0.323), (x, y + d * length, 0.425), 0.085, 0.039, BLACK)
                v.box(x, y + d * length, 0.462, 0.079, 0.067, 0.138, FRAME)
            v.box(x, y, 0.377, 0.126, 0.112, 0.125, "4d535b")
        _spin(
            v,
            s,
            REAR,
            [
                (0, 0.152, FRAME),
                (0.09, 0.144, FRAME),
                (0.194, 0.067, "454950"),
                (0.59, 0.052, FRAME),
                (0.598, 0.151, "4b5055"),
                (0.762, 0.157, "41464d"),
            ],
            12,
        )
        _spin(
            v,
            s,
            FRONT,
            [
                (0.611, 0.067, "454950"),
                (0.716, 0.136, FRAME),
                (0.838, 0.153, "4d535b"),
                (0.903, 0.153, "393b41"),
            ],
            12,
            close=True,
        )

    v.box(0, FRONT, TYRE, 1.284, 0.114, 0.105, FRAME)
    v.box(0, 4.809, 0.54, 0.585, 1.04, 0.431, "454950")
    v.box(0, 4.066, 0.469, 0.352, 0.461, 0.28, "575f66")
    v.beam((0, REAR, TYRE), (0, 3.911, 0.459), 0.086, 0.086, "535962")
    for y in (0.627, 2.208, 3.742):
        v.box(0, y, 0.656, 0.737, 0.089, 0.126, FRAME)
    # Tucked horizontally between the rails under the rear overhang.
    v.scene.cylinder(v.at(0, 0.556, 0.422), TYRE, 0.184, BLACK, 20)
    v.scene.cylinder(v.at(0, 0.556, 0.328), 0.189, 0.014, STEEL, 16)
    v.scene.cylinder(v.at(0, 0.556, 0.312), 0.059, 0.026, FRAME, 10)


def _bolt(v, side, x, y, z):
    base = _ring(v, side * x, y, z, 0.013, 6)
    head = _ring(v, side * (x + 0.009), y, z, 0.011, 6)
    _strip(v, base, head, "6a7580", side)
    _cap(v, head, RIM, side)


def _subframe(v):
    # A flexible bedding strip isolates the body runners from each chassis
    # rail. Each runner carries a row of full-width pressed crossmembers.
    toe = RAIL_TOP + 0.012
    length = BOX - 0.154
    centre = 0.092 + length / 2
    edge = WIDTH / 2 - 0.051
    for s in (-1, 1):
        x = s * RAIL_X
        v.box(x, centre, RAIL_TOP + 0.006, 0.091, length, 0.012, BLACK)
        v.box(
            x,
            centre,
            (toe + BEARER_BASE) / 2,
            0.084,
            length,
            BEARER_BASE - toe - 0.016,
            "444f5c",
        )
        for z in (toe + 0.004, BEARER_BASE - 0.004):
            v.box(x, centre, z, 0.108, length, 0.008, "5c6b7a")
        # Bolted side plates span the joint between the two frames.
        for y in (0.268, 1.006, 2.038, 3.286, 3.984):
            v.box(s * 0.462, y, 0.735, 0.012, 0.125, 0.239, FRAME)
            for z in (0.661, 0.811):
                v.box(s * 0.450, y, z, 0.012, 0.118, 0.077, "505b69")
                for dy in (-0.029, 0.029):
                    _bolt(v, s, 0.468, y + dy, z)

        # Folded side valance, with the bearer ends seated inside its lip.
        v.box(
            s * (edge + 0.012), BOX / 2, UNDERSIDE - 0.046, 0.024, BOX, 0.092, "445b74"
        )
        v.box(
            s * (edge + 0.014), BOX / 2, UNDERSIDE - 0.096, 0.033, BOX, 0.008, "78899d"
        )
        # Two short stays support the rear mudguard at its shoulders.
        for dy in (-0.28, 0.28):
            z = TYRE + (0.420**2 - dy**2) ** 0.5
            v.beam(
                (s * 0.978, REAR + dy, z),
                (s * 1.009, REAR + 1.26 * dy, UNDERSIDE - 0.06),
                0.042,
                0.021,
                "647180",
            )
            _bolt(v, s, edge + 0.024, REAR + 1.26 * dy, UNDERSIDE - 0.06)

    # Keep a bearer directly above each side-guard mounting foot.
    stations = (
        0.134,
        0.54,
        0.946,
        1.352,
        1.758,
        *GUARD_MOUNTS,
        2.598,
        3.468,
        BOX - 0.055,
    )
    for y in stations:
        v.box(0, y - 0.026, UNDERSIDE - 0.057, 2 * edge, 0.008, 0.1, "424e5b")
        for z in (BEARER_BASE + 0.0035, UNDERSIDE - 0.0035):
            v.box(0, y, z, 2 * edge, 0.060, 0.007, "606e7d")


def _tank(v, x, y, z, w, length, h, colour):
    # Octagonal sections with straps following the same folded corners.
    def section(dy, extra):
        a, b = w / 2 + extra, h / 2 + extra
        k = 0.039
        return [
            v.at(x + dx, y + dy, z + dz)
            for dx, dz in (
                (-a + k, b),
                (a - k, b),
                (a, b - k),
                (a, -b + k),
                (a - k, -b),
                (-a + k, -b),
                (-a, -b + k),
                (-a, b - k),
            )
        ]

    a, b = section(-length / 2, 0), section(length / 2, 0)
    _strip(v, a, b, colour)
    _cap(v, a, colour, -1)
    _cap(v, b, colour)
    for sign in (-1, 1):
        d = 0.345 * sign * length
        _strip(v, section(d - 0.024, 0.009), section(d + 0.024, 0.009), STEEL)
        v.box(x / 2, y + d, z - h / 2 - 0.013, abs(x) + w - 0.044, 0.052, 0.024, FRAME)


def _equipment(v):
    # Fuel tank on the left, battery box and muffler on the right.
    _tank(v, -0.733, 2.932, 0.533, 0.366, 1.17, 0.362, "58616b")
    v.scene.cylinder(v.at(-0.827, 2.673, 0.728), 0.049, 0.047, FRAME, 10)
    v.scene.cylinder(v.at(-0.827, 2.673, 0.754), 0.057, 0.023, "88929a", 12)
    _tank(v, 0.715, 2.483, 0.495, 0.285, 0.708, 0.254, "7e8385")
    v.beam((0.715, 2.129, 0.49), (0.89, 2.057, 0.328), 0.075, 0.073, "696c6a")
    v.box(0.704, 3.373, 0.523, 0.429, 0.822, 0.366, "2f333a")
    v.box(0.708, 3.373, 0.697, 0.454, 0.843, 0.055, FRAME)
    for y in (3.09, 3.658):
        v.box(0.923, y, 0.576, 0.018, 0.042, 0.244, STEEL)
        v.box(0.935, y, 0.604, 0.012, 0.056, 0.041, FRAME)
        v.box(0.667, y, 0.338, 0.54, 0.049, 0.042, FRAME)
    for s in (-1, 1):
        for y in GUARD_MOUNTS:
            top = BEARER_BASE - 0.012
            v.box(s * 0.916, y, top + 0.006, 0.147, 0.09, 0.012, "606e7d")
            v.box(s * 0.943, y, (top + 0.264) / 2, 0.042, 0.056, top - 0.264, FRAME)
            v.beam(
                (s * 0.941, y, top - 0.102), (s * 0.851, y, top), 0.039, 0.018, "535e6c"
            )
            _bolt(v, s, 0.964, y, top - 0.039)
        for z in (0.326, 0.529):
            v.box(s * 0.986, 3.027, z, 0.047, 2.027, 0.071, STEEL)
            v.box(s * 1.01, 3.027, z + 0.027, 0.004, 2.027, 0.009, "c4cbd0")
            for y in GUARD_MOUNTS:
                v.box(s * 1.012, y, z, 0.01, 0.014, 0.014, FRAME)
            for y in (2.02, 4.034):
                v.box(s * 0.986, y, z, 0.052, 0.021, 0.076, "687585")


def _lens(v, x, colour, bright):
    # A bevel around each separate rear lens and its horizontal prisms.
    def rim(y, u, w):
        k = 0.012
        return [
            v.at(x + dx, y, 0.68 + dz)
            for dx, dz in (
                (-u + k, -w),
                (u - k, -w),
                (u, -w + k),
                (u, w - k),
                (u - k, w),
                (-u + k, w),
                (-u, w - k),
                (-u, -w + k),
            )
        ]

    a, b = rim(-0.059, 0.059, 0.078), rim(-0.082, 0.052, 0.069)
    _strip(v, a, b, colour)
    _cap(v, b, colour)
    for k in range(-2, 3):
        v.box(x, -0.084, 0.68 + k * 0.024, 0.089, 0.007, 0.006, bright)


def _rear(v):
    # Crossmember, recessed plate and rear underrun guard. Reflective strips
    # set the overall rear limit, 110 mm behind the doors.
    v.box(0, 0.043, 0.702, 1.998, 0.112, 0.193, "364254")
    # Full-width rear sill above the lamp panel. The rear edge of the
    # longitudinal runners abuts this member at 92 mm from the door face.
    lamp_top = 0.702 + 0.193 / 2
    v.box(
        0,
        0.047,
        (lamp_top + UNDERSIDE) / 2,
        WIDTH - 0.102,
        0.09,
        UNDERSIDE - lamp_top,
        "394c63",
    )
    v.box(0, -0.005, lamp_top + 0.012, 1.995, 0.014, 0.024, "748399")
    v.box(0, -0.028, 0.678, 0.492, 0.074, 0.186, FRAME)
    plate(v)
    v.box(0, -0.046, 0.385, 1.957, 0.118, 0.098, "505965")
    v.box(0, -0.103, 0.425, 1.949, 0.009, 0.011, STEEL)
    for s in (-1, 1):
        # Rubber dock buffers on steel backing plates, below the door rods.
        v.box(s * 0.861, -0.007, UNDERSIDE - 0.094, 0.226, 0.018, 0.134, FRAME)
        v.box(s * 0.861, -0.049, UNDERSIDE - 0.094, 0.191, 0.066, 0.114, RUBBER)
        for dx in (-0.054, 0, 0.054):
            v.box(s * 0.861 + dx, -0.086, UNDERSIDE - 0.094, 0.038, 0.008, 0.106, BLACK)
        v.box(s * RAIL_X, -0.006, UNDERSIDE - 0.087, 0.086, 0.016, 0.158, "536174")
        for dz in (0.045, 0.127):
            v.box(s * RAIL_X, -0.018, UNDERSIDE - dz, 0.021, 0.008, 0.021, STEEL)
        v.box(s * 0.573, 0.012, 0.506, 0.088, 0.097, 0.394, FRAME)
        v.beam((s * 0.573, 0.034, 0.408), (s * 0.4, 0.303, 0.566), 0.065, 0.067, FRAME)
        for i, c in enumerate(("ece8d8", "c53030", "ece8d8", "c53030")):
            v.box(s * (0.511 + 0.123 * i), -0.107, 0.381, 0.121, 0.006, 0.037, c)
        v.box(s * 0.263, -0.035, 0.711, 0.041, 0.079, 0.095, BLACK)
        v.box(s * 0.763, 0.004, 0.678, 0.434, 0.13, 0.193, "202329")
        for u in (0.563, 0.963):
            v.box(s * u, -0.063, 0.68, 0.01, 0.007, 0.011, STEEL)
        v.part("reverse")
        _lens(v, s * 0.636, "d8d9d2", "f5f5e5")
        v.part("stop")
        _lens(v, s * 0.763, "c91621", "ff5341")
        v.part("indicatorL" if s < 0 else "indicatorR")
        _lens(v, s * 0.89, "ed761d", "ffb531")
        v.part("body")


def build(v):
    v.part("body")
    _drivetrain(v)
    _subframe(v)
    _equipment(v)
    _rear(v)
    for side in (-1, 1):
        for rear in (False, True):
            _wheel(v, side, rear)
            v.part("body")
            _fender(v, side, rear)
