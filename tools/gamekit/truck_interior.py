# SPDX-License-Identifier: MIT
"""Left-hand-drive light truck interior in metres, measured from the tailgate.

The wheel rotates about its boss and the moving driver selects a belt mesh.
Keep the live speed/gear/time rectangle clear of decorative instrument work.
"""

from itertools import pairwise
from math import cos, pi, sin, tau

from huashan_scene import BOX
from truck_ride import DASH, STEERING

RUBBER = "202329"
GAP = "10151c"
GRAPHITE = "353c47"
PAD = "495361"
PANEL = "727b85"
SATIN = "acb9c4"
FABRIC = "4c5a6b"
WEAVE = "67778b"
STITCH = "9cabb8"
INK = "111921"
WHITE = "e7f5fa"
RED = "ea4837"


def _rect(x, y, width, height, corner, segments=3):
    w, h = width / 2, height / 2
    c = min(corner, w * 0.96, h * 0.96)
    ring = []
    for i, (dx, dy) in enumerate(((1, -1), (1, 1), (-1, 1), (-1, -1))):
        for j in range(segments + 1):
            a = pi * (i - 1 + j / segments) / 2
            ring.append((x + dx * (w - c) + c * cos(a), y + dy * (h - c) + c * sin(a)))
    return ring


def _strip(v, ring, other, color):
    n = len(ring)
    v.scene.mesh(
        ring + other,
        [(i, j, j + n, i + n) for i in range(n) for j in [(i + 1) % n]],
        color,
    )


class _Plane:
    """Local right, up and facing vectors shared by the wheel and tilted fascias."""

    def __init__(self, v, origin=(0, 0, 0), up=(1, 0)):
        self.v = v
        self.x, self.y, self.z = origin
        self.a, self.b = up

    def p(self, x, y, d):
        return self.v.at(
            self.x + x,
            self.y + self.a * y - self.b * d,
            self.z + self.b * y + self.a * d,
        )

    def box(self, x, y, d, w, h, thickness, color):
        self.v.scene.mesh(
            [
                self.p(x + i * w / 2, y + j * h / 2, d + k * thickness / 2)
                for k in (-1, 1)
                for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))
            ],
            BOX,
            color,
        )

    def line(self, start, end, d, w, color):
        self.v.beam(self.p(*start, d), self.p(*end, d), w, w, color)

    def mould(self, rings, color, back=False):
        previous = None
        for outline, d, tint in rings:
            current = [self.p(a, b, d) for a, b in outline]
            if previous is not None:
                _strip(self.v, previous, current, tint)
            elif back:
                self.v.scene.mesh(current, [list(reversed(range(len(current))))], tint)
            previous = current
        self.v.scene.mesh(previous, [list(range(len(previous)))], color)

    def bezel(self, x, y, d, w, h, thickness, corner, rim, side, face):
        n = 3 if corner > 0.014 else 1
        outer = _rect(x, y, w, h, corner, n)
        self.mould(
            [
                (outer, d - thickness, side),
                (outer, d - min(rim, thickness * 0.45), side),
                (_rect(x, y, w - 2 * rim, h - 2 * rim, corner * 0.69, n), d, face),
            ],
            face,
            back=True,
        )

    def dial(self, x, y, profile, count=16):
        self.mould(
            [
                (
                    [
                        (x + r * cos(i * tau / count), y + r * sin(i * tau / count))
                        for i in range(count)
                    ],
                    d,
                    color,
                )
                for r, d, color in profile
            ],
            profile[-1][2],
            back=True,
        )


def _wheel(v):
    f = _Plane(v, STEERING, (0.8, 0.6))
    # An angled telescopic column, boss and two independent switch stalks.
    f.dial(
        0,
        0,
        [
            (0.064, -0.437, GAP),
            (0.061, -0.172, GRAPHITE),
            (0.073, -0.133, PAD),
            (0.066, -0.071, RUBBER),
            (0.05, -0.046, GAP),
        ],
    )
    for s in (-1, 1):
        f.line((s * 0.056, 0), (s * 0.172, 0.038), -0.086, 0.018, RUBBER)
        f.box(s * 0.174, 0.039, -0.086, 0.075, 0.031, 0.029, GRAPHITE)
        for i in range(3):
            f.box(s * (0.187 + i * 0.007), 0.039, -0.086, 0.002, 0.032, 0.031, GAP)
        f.box(s * 0.154, 0.04, -0.071, 0.013, 0.002, 0.002, WHITE)
    v.part("steering")
    # Three wrapped sections, grained thumb pads and a sewn inner seam.
    count = 56
    for k in range(count):

        def ring(i):
            a = tau * i / count
            t = 0.0175 + 0.0035 * max(0, 1 - abs(abs(sin(a)) - 0.24) * 8)
            return [
                f.p(
                    (0.191 + t * cos(j * tau / 10)) * cos(a),
                    (0.191 + t * cos(j * tau / 10)) * sin(a),
                    t * sin(j * tau / 10),
                )
                for j in range(10)
            ]

        tint = GRAPHITE if abs(sin((k + 0.5) * tau / count)) < 0.48 else RUBBER
        _strip(v, ring(k + 1), ring(k), tint)
        if k % 2 == 0:
            a, b = k * tau / count, (k + 0.69) * tau / count
            f.line(
                (0.177 * cos(a), 0.177 * sin(a)),
                (0.177 * cos(b), 0.177 * sin(b)),
                0.012,
                0.0018,
                PANEL,
            )
    for sign in (-1, 1):
        for d, trim, color in [
            (-0.03, 0, RUBBER),
            (-0.018, 0.006, SATIN),
            (-0.013, 0.011, GRAPHITE),
        ]:
            outline = [
                (sign * x, y)
                for x, y in (
                    (0.061, -0.047 + trim),
                    (0.183, -0.033 + trim),
                    (0.185, 0.024 - trim),
                    (0.061, 0.018 - trim),
                )
            ][::sign]
            f.mould(
                [(outline, d - 0.017, color), (outline, d, color)], color, back=True
            )
        for dy in (-0.013, 0.005):
            f.bezel(
                sign * 0.118, dy, -0.009, 0.041, 0.015, 0.005, 0.003, 0.002, GAP, RUBBER
            )
            f.box(sign * 0.118, dy, -0.006, 0.009, 0.0016, 0.001, WHITE)
        f.box(sign * 0.118, 0.005, -0.006, 0.0016, 0.009, 0.001, WHITE)
        f.line((sign * 0.026, -0.052), (sign * 0.046, -0.184), -0.014, 0.017, PANEL)
    # Central horn pad with a moulded lip, recessed badge and round boss.
    f.bezel(0, -0.008, 0.009, 0.18, 0.117, 0.064, 0.028, 0.014, RUBBER, GRAPHITE)
    f.bezel(0, -0.009, 0.015, 0.149, 0.088, 0.009, 0.024, 0.004, GRAPHITE, PAD)
    f.dial(
        0,
        -0.006,
        [(0.024, 0.014, RUBBER), (0.023, 0.017, SATIN), (0.019, 0.018, GRAPHITE)],
    )
    for s in (-1, 1):
        f.line((s * 0.012, -0.003), (0, -0.012), 0.019, 0.003, SATIN)
    v.part("cockpit")


def _instruments(v):
    # The two small instruments are coolant and fuel gauges. Leave the central
    # speedometer, selector and clock to the game's dashboard renderer.
    f = _Plane(v, DASH, (0.28, 0.96))
    f.mould(
        [
            (_rect(0, -0.064, 0.401, 0.21, 0.036), -0.115, GRAPHITE),
            (_rect(0, -0.035, 0.508, 0.257, 0.047), -0.026, PAD),
            (_rect(0, -0.026, 0.514, 0.245, 0.052), 0.018, GRAPHITE),
            (_rect(0, -0.02, 0.481, 0.21, 0.043), 0.022, RUBBER),
            (_rect(0, -0.02, 0.46, 0.193, 0.04), -0.014, GAP),
        ],
        INK,
        back=True,
    )
    f.bezel(0, 0, -0.006, 0.221, 0.103, 0.009, 0.009, 0.005, PANEL, "0c171e")
    for s in (-1, 1):
        cx = s * 0.171
        f.dial(
            cx,
            0,
            [
                (0.053, -0.015, GAP),
                (0.053, -0.006, SATIN),
                (0.05, -0.004, PANEL),
                (0.047, -0.007, RUBBER),
            ],
            24,
        )
        v.part("instruments")
        for i in range(17):
            a = pi * (1.18 - i * 1.36 / 16)
            r = 0.035 if i % 4 == 0 else 0.039
            f.line(
                (cx + r * cos(a), r * sin(a)),
                (cx + 0.044 * cos(a), 0.044 * sin(a)),
                -0.005,
                0.0021,
                RED if i in ((15, 16) if s < 0 else (0, 1)) else WHITE,
            )
        a = 0.54 * pi if s < 0 else 0.33 * pi
        f.line((cx, 0), (cx + 0.036 * cos(a), 0.036 * sin(a)), 0.0005, 0.004, RED)
        f.dial(cx, 0, [(0.008, -0.005, PAD), (0.006, 0.003, SATIN)], 10)
        if s < 0:
            # Coolant thermometer and two wave crests.
            f.box(cx, -0.021, -0.004, 0.002, 0.015, 0.002, WHITE)
            f.dial(cx, -0.029, [(0.003, -0.006, WHITE), (0.003, -0.003, WHITE)], 8)
            for k in range(3):
                f.box(
                    cx + 0.002, -0.015 - k * 0.004, -0.004, 0.005, 0.001, 0.001, WHITE
                )
            for k in range(-2, 2):
                dy = 0.001 * (-1) ** k
                f.line(
                    (cx + 0.006 * k, -0.035 + dy),
                    (cx + 0.006 * (k + 1), -0.035 - dy),
                    -0.003,
                    0.0015,
                    WHITE,
                )
        else:
            # Fuel pump, hose and filler-side marker.
            f.box(cx - 0.003, -0.025, -0.005, 0.012, 0.018, 0.002, WHITE)
            f.box(cx - 0.003, -0.022, -0.003, 0.008, 0.006, 0.002, INK)
            f.box(cx - 0.003, -0.034, -0.003, 0.015, 0.002, 0.002, WHITE)
            hose = [
                (0.003, -0.026),
                (0.006, -0.028),
                (0.006, -0.031),
                (0.01, -0.031),
                (0.01, -0.022),
                (0.006, -0.017),
            ]
            for (x, y), (xx, yy) in pairwise(hose):
                f.line((cx + x, y), (cx + xx, yy), -0.004, 0.0015, WHITE)
        v.part("cockpit")
        f.box(s * 0.099, 0.063, -0.012, 0.013, 0.003, 0.002, "446156")
        for dy in (-0.005, 0.005):
            f.line((s * 0.108, 0.063), (s * 0.102, 0.063 + dy), -0.011, 0.002, "446156")
    # The narrow return casts a shadow without crossing the LCD sightline.
    f.bezel(0, 0.086, 0.054, 0.397, 0.014, 0.057, 0.005, 0.003, GRAPHITE, RUBBER)


def _vent(f, x, y, w, h):
    f.bezel(x, y, 0, w, h, 0.017, 0.017, 0.007, PANEL, RUBBER)
    f.box(x, y, 0.0005, w - 0.022, h - 0.018, 0.003, GAP)
    for k in range(-2, 3):
        f.box(x, y + k * (h - 0.026) / 5, 0.004, w - 0.023, 0.004, 0.013, PAD)
    f.bezel(x + 0.012, y, 0.015, 0.032, 0.015, 0.012, 0.004, 0.003, GRAPHITE, SATIN)


def _dash(v):
    # Padded full-width crash rail and the lighter glove box moulding below it.
    base = _Plane(v)
    base.mould(
        [
            (_rect(0, 5.59, 1.636, 0.251, 0.03), 1.067, PANEL),
            (_rect(0, 5.556, 1.711, 0.327, 0.043), 1.307, PANEL),
            (_rect(0, 5.556, 1.728, 0.34, 0.048), 1.32, GAP),
            (_rect(0, 5.555, 1.753, 0.353, 0.046), 1.395, GRAPHITE),
            (_rect(0, 5.571, 1.714, 0.317, 0.043), 1.428, PAD),
        ],
        GRAPHITE,
        back=True,
    )
    v.box(0, 5.688, 1.062, 1.706, 0.076, 0.417, GRAPHITE)
    for s in (-1, 1):
        base.bezel(
            0.397 * s, 5.657, 1.433, 0.454, 0.032, 0.012, 0.009, 0.003, RUBBER, GAP
        )
        for i in range(9):
            base.box(
                0.397 * s + 0.046 * (i - 4), 5.657, 1.435, 0.004, 0.028, 0.004, GRAPHITE
            )
    panel = _Plane(v, (0, 5.391, 1.272), (0, 1))
    panel.bezel(0.506, -0.082, 0.009, 0.446, 0.212, 0.017, 0.019, 0.005, GAP, PANEL)
    panel.bezel(
        0.506, -0.014, 0.021, 0.126, 0.032, 0.02, 0.009, 0.006, RUBBER, GRAPHITE
    )
    panel.box(0.506, -0.011, 0.024, 0.093, 0.009, 0.006, SATIN)
    for x in (-0.797, 0.795):
        _vent(panel, x, 0.033, 0.114, 0.133)
    # Raised centre stack. Its rear face stays clear of the passenger's knees.
    f = _Plane(v, (0.072, 5.35, 1.305), (0.28, 0.96))
    f.bezel(0, -0.044, 0, 0.382, 0.489, 0.126, 0.045, 0.018, GRAPHITE, PAD)
    for x in (-0.081, 0.081):
        _vent(f, x, 0.134, 0.154, 0.078)
    f.bezel(0, 0.013, 0.006, 0.328, 0.136, 0.021, 0.012, 0.007, SATIN, INK)
    f.bezel(0, 0.013, 0.01, 0.218, 0.098, 0.01, 0.009, 0.005, RUBBER, "203244")
    # Recessed radio tuning scale, with thin graduations over the dark glass.
    for k in range(31):
        f.box(
            (k - 15) * 0.006,
            0.009,
            0.011,
            0.001,
            0.009 if k % 5 == 0 else 0.005,
            0.0014,
            PANEL,
        )
    f.box(0, 0.018, 0.011, 0.184, 0.001, 0.0014, PANEL)
    f.box(0.028, 0.01, 0.012, 0.002, 0.032, 0.0018, RED)
    for sign in (-1, 1):
        cx = sign * 0.137
        f.dial(
            cx,
            0.04,
            [(0.017, 0.005, RUBBER), (0.017, 0.016, SATIN), (0.014, 0.019, GRAPHITE)],
        )
        for i in range(3):
            y = 0.003 - i * 0.018
            f.box(cx, y, 0.008, 0.03, 0.014, 0.006, GRAPHITE)
            f.box(cx, y, 0.012, 0.009, 0.002, 0.002, STITCH)
    f.bezel(0, -0.098, 0.006, 0.313, 0.052, 0.016, 0.006, 0.003, GAP, GRAPHITE)
    for i in (-3, -2, -1, 0, 1, 2, 3):
        f.box(i * 0.042, -0.098, 0.008, 0.039, 0.037, 0.009, RUBBER)
    for a, b in [
        ((0, -0.085), (-0.011, -0.106)),
        ((0, -0.085), (0.011, -0.106)),
        ((-0.011, -0.106), (0.011, -0.106)),
    ]:
        f.line(a, b, 0.016, 0.0036, RED)
    for i in (-1, 0, 1):
        cx, cy = 0.105 * i, -0.185
        f.dial(
            cx,
            cy,
            [
                (0.04, -0.002, RUBBER),
                (0.039, 0.008, GAP),
                (0.031, 0.012, SATIN),
                (0.029, 0.029, GRAPHITE),
                (0.023, 0.032, RUBBER),
            ],
        )
        for k in range(9):
            a = pi * (1.13 - 0.161 * k)
            color = ("268ae2" if k < 4 else RED) if i == -1 else STITCH
            f.line(
                (cx + 0.041 * cos(a), cy + 0.041 * sin(a)),
                (cx + 0.046 * cos(a), cy + 0.046 * sin(a)),
                0.004,
                0.003,
                color,
            )
        a = pi * (0.5 - 0.21 * i)
        f.line(
            (cx + 0.011 * cos(a), cy + 0.011 * sin(a)),
            (cx + 0.024 * cos(a), cy + 0.024 * sin(a)),
            0.033,
            0.0025,
            WHITE,
        )
    _instruments(v)


def _seat(v, x, w, centres):
    base = _Plane(v)
    for s in (-1, 1):
        v.box(x + s * (w / 2 - 0.083), 4.737, 0.904, 0.043, 0.54, 0.089, RUBBER)
        v.box(x + s * (w / 2 - 0.083), 4.737, 0.956, 0.057, 0.554, 0.018, PANEL)
    base.bezel(x, 4.756, 1.032, w - 0.036, 0.509, 0.076, 0.041, 0.015, RUBBER, GRAPHITE)
    # Wrap cushion seams and bolsters around the lower corners.
    base.mould(
        [
            (_rect(x, 4.759, w - 0.012, 0.464, 0.053), 1.028, RUBBER),
            (_rect(x, 4.766, w, 0.529, 0.043), 1.097, GRAPHITE),
            (_rect(x, 4.766, w - 0.031, 0.504, 0.058), 1.139, FABRIC),
            (_rect(x, 4.769, w - 0.083, 0.469, 0.059), 1.154, WEAVE),
        ],
        FABRIC,
    )
    # Front-facing seatback; increasing local vertical coordinates lean aft.
    back = _Plane(v, (x, 4.433, 1.444), (0.185, -0.98274))
    back.mould(
        [
            (_rect(0, 0.012, w - 0.081, 0.599, 0.06), -0.047, GRAPHITE),
            (_rect(0, 0.012, w - 0.008, 0.669, 0.077), 0.002, FABRIC),
            (_rect(0, 0.012, w - 0.031, 0.654, 0.078), 0.069, WEAVE),
            (_rect(0, 0.012, w - 0.101, 0.62, 0.067), 0.086, FABRIC),
        ],
        FABRIC,
        back=True,
    )
    for side in (-1, 1):
        k = side * (w / 2 - 0.061)
        back.bezel(k, 0.062, 0.118, 0.073, 0.442, 0.066, 0.034, 0.016, FABRIC, GRAPHITE)
        base.bezel(
            x + k, 4.763, 1.177, 0.077, 0.432, 0.055, 0.031, 0.017, FABRIC, GRAPHITE
        )
    bw = (w - 0.212) / len(centres)
    for cx in centres:
        back.bezel(cx - x, 0.018, 0.098, bw, 0.484, 0.017, 0.021, 0.007, FABRIC, WEAVE)
        base.bezel(cx, 4.791, 1.159, bw, 0.369, 0.012, 0.023, 0.005, FABRIC, WEAVE)
        for k in (-1, 0, 1):
            back.box(
                cx - x, 0.024 + 0.106 * k, 0.098, bw - 0.012, 0.004, 0.0025, FABRIC
            )
            base.box(cx, 4.792 + 0.077 * k, 1.159, bw - 0.016, 0.004, 0.0025, FABRIC)
        for side in (-1, 1):
            back.box(
                cx - x + side * (bw * 0.5 - 0.012),
                0.024,
                0.099,
                0.0025,
                0.411,
                0.0025,
                STITCH,
            )
            v.scene.cylinder(
                v.at(cx + side * 0.072, 4.401, 1.795), 0.009, 0.117, SATIN, 8
            )
        head = _Plane(v, (cx, 4.398, 1.905), (0.11, -0.99393))
        head.bezel(0, 0, 0.054, 0.307, 0.208, 0.137, 0.061, 0.034, GRAPHITE, FABRIC)
        head.bezel(0, 0, 0.059, 0.259, 0.147, 0.018, 0.043, 0.007, FABRIC, WEAVE)


def _webbing(v, route):
    # Build the belt as a tape rather than a bar. Shared edges avoid gaps as
    # it passes over a shoulder and returns across the lap.
    vertices = []
    for i, (x, y, z) in enumerate(route):
        a, b = route[max(0, i - 1)], route[min(len(route) - 1, i + 1)]
        dx, dz = b[0] - a[0], b[2] - a[2]
        half = 0.022 / max((dx * dx + dz * dz) ** 0.5, 0.001)
        vertices.extend(v.at(x + s * dz * half, y, z - s * dx * half) for s in (-1, 1))
    v.scene.mesh(
        vertices,
        [(k, k + 1, k + 3, k + 2) for k in range(0, len(vertices) - 2, 2)],
        RUBBER,
    )


def _belts(v):
    for x in (-0.814, 0.814):
        v.box(x, 4.396, 1.883, 0.071, 0.068, 0.108, GRAPHITE)
        v.box(x, 4.433, 1.876, 0.053, 0.009, 0.032, SATIN)
        v.box(x, 4.438, 1.863, 0.049, 0.01, 0.007, GAP)
    for x in (-0.142, 0.345):
        v.beam((x, 4.579, 1.019), (x, 4.753, 1.209), 0.03, 0.031, RUBBER)
        v.box(x, 4.753, 1.213, 0.047, 0.073, 0.061, GRAPHITE)
        v.box(x, 4.76, 1.243, 0.037, 0.038, 0.009, RED)
    _webbing(v, [(0.814, 4.441, 1.865), (0.81, 4.482, 1.34), (0.809, 4.553, 1.043)])
    v.part("Belt00Open")
    _webbing(v, [(-0.814, 4.441, 1.865), (-0.811, 4.483, 1.42), (-0.81, 4.553, 1.043)])
    v.box(-0.81, 4.476, 1.561, 0.069, 0.019, 0.042, PANEL)
    v.part("Belt00Closed")
    _webbing(
        v,
        [
            (-0.814, 4.441, 1.865),
            (-0.684, 4.733, 1.752),
            (-0.603, 4.893, 1.675),
            (-0.442, 4.97, 1.524),
            (-0.254, 4.913, 1.329),
            (-0.142, 4.753, 1.22),
        ],
    )
    _webbing(
        v,
        [
            (-0.142, 4.753, 1.22),
            (-0.341, 4.982, 1.285),
            (-0.572, 4.982, 1.285),
            (-0.807, 4.585, 1.085),
        ],
    )
    v.part("cockpit")


def _floor(v):
    v.box(0, 5.007, 0.834, 1.784, 1.433, 0.032, RUBBER)
    mat = _Plane(v)
    for x, w in ((-0.47, 0.632), (0.433, 0.682)):
        mat.bezel(x, 5.268, 0.857, w, 0.544, 0.009, 0.027, 0.002, GRAPHITE, RUBBER)
        for j in range(11):
            mat.box(x + (j - 5) * 0.049, 5.271, 0.857, 0.01, 0.419, 0.004, GRAPHITE)
    # Left clutch, brake and narrower accelerator.
    for x, w, h in (
        (-0.64, 0.088, 0.095),
        (-0.465, 0.096, 0.095),
        (-0.309, 0.065, 0.131),
    ):
        v.beam((x, 5.54, 1.092), (x, 5.343, 0.929), 0.024, 0.016, PANEL)
        p = _Plane(v, (x, 5.343, 0.929), (0.51, 0.86017))
        p.bezel(0, 0, 0.016, w, h, 0.026, 0.013, 0.005, RUBBER, GRAPHITE)
        for j in range(-2, 3):
            p.box(0, 0.015 * j, 0.017, w * 0.78, 0.005, 0.005, GAP)
    # Manual gear selector, concertina boot, bright trim and shift diagram.
    x, y = -0.063, 5.146
    mat.bezel(x, y, 0.969, 0.192, 0.201, 0.12, 0.029, 0.017, RUBBER, GRAPHITE)
    mat.dial(
        x, y, [(0.082, 0.964, SATIN), (0.076, 0.977, PANEL), (0.071, 0.979, RUBBER)]
    )
    mat.dial(
        x,
        y,
        [
            (
                0.071 - i * 0.0075 + (0.007 if i % 2 else 0),
                0.978 + i * 0.013,
                RUBBER if i % 2 else GAP,
            )
            for i in range(9)
        ],
        12,
    )
    v.scene.cylinder(v.at(x, y, 1.13), 0.015, 0.138, PANEL, 12)
    mat.dial(
        x,
        y,
        [
            (0.022, 1.189, RUBBER),
            (0.038, 1.222, GRAPHITE),
            (0.039, 1.245, RUBBER),
            (0.033, 1.257, SATIN),
            (0.031, 1.261, GRAPHITE),
        ],
    )
    for i in (-1, 0, 1):
        mat.box(x + i * 0.015, y, 1.262, 0.002, 0.028, 0.0015, SATIN)
    mat.box(x, y, 1.262, 0.032, 0.002, 0.0015, SATIN)


def build(v):
    v.part("cockpit")
    _floor(v)
    _seat(v, -0.465, 0.561, [-0.465])
    _seat(v, 0.37, 0.804, [0.199, 0.541])
    _belts(v)
    _dash(v)
    _wheel(v)
    v.part("body")
