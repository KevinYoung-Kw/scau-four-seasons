# SPDX-License-Identifier: MIT
"""2026 single-seater running gear, +X forward. Illustrative suspension pickups.

Push-rods and 18-inch rims follow the SF-26 specification sheet. Brake diameters
are example values within FIA Section C11.3, not measurements of the race car.
"""

import itertools
from math import cos, pi, sin, tau
from types import SimpleNamespace

from mathutils import Vector

# Small moulded characters, expressed as stroke paths on a 6 by 10 grid.
_TYPE = {
    '0': [[(0, 2), (0, 8), (2, 10), (4, 10), (6, 8), (6, 2), (4, 0), (2, 0), (0, 2)]],
    '1': [[(1, 8), (3, 10), (3, 0)]],
    '2': [[(0, 8), (2, 10), (4, 10), (6, 8), (6, 6), (0, 1), (0, 0), (6, 0)]],
    '3': [
        [(0, 9), (1, 10), (5, 10), (6, 9), (6, 6), (5, 5), (6, 4), (6, 1), (5, 0), (1, 0), (0, 1)],
        [(2, 5), (5, 5)],
    ],
    '5': [[(6, 10), (0, 10), (0, 5), (5, 5), (6, 4), (6, 1), (5, 0), (1, 0), (0, 1)]],
    '7': [[(0, 10), (6, 10), (2, 0)]],
    '8': [
        [
            (1, 5),
            (0, 6),
            (0, 9),
            (1, 10),
            (5, 10),
            (6, 9),
            (6, 6),
            (5, 5),
            (6, 4),
            (6, 1),
            (5, 0),
            (1, 0),
            (0, 1),
            (0, 4),
            (1, 5),
            (5, 5),
        ]
    ],
    '-': [[(0, 5), (6, 5)]],
    '/': [[(0, 0), (6, 10)]],
    'M': [[(0, 0), (0, 10), (3, 4), (6, 10), (6, 0)]],
    'E': [[(6, 10), (0, 10), (0, 0), (6, 0)], [(0, 5), (5, 5)]],
    'D': [[(0, 0), (0, 10), (4, 10), (6, 8), (6, 2), (4, 0), (0, 0)]],
    'I': [[(3, 0), (3, 10)]],
    'U': [[(0, 10), (0, 2), (2, 0), (4, 0), (6, 2), (6, 10)]],
    'F': [[(6, 10), (0, 10), (0, 0)], [(0, 5), (5, 5)]],
    'R': [[(0, 0), (0, 10), (5, 10), (6, 9), (6, 6), (5, 5), (0, 5)], [(2, 5), (6, 0)]],
    'L': [[(0, 10), (0, 0), (6, 0)]],
}


def _loft(v, name, sections, mat, parent=None, closed=False, smooth=False):
    """Join corresponding vertices of consecutive closed cross sections."""
    n, m = len(sections), len(sections[0])
    faces = []
    for i in range(n if closed else n - 1):
        a, b = i * m, ((i + 1) % n) * m
        for j in range(m):
            k = (j + 1) % m
            faces.append((a + j, b + j, b + k, a + k))
    if not closed:
        faces.extend([tuple(range(m)), tuple(reversed(range(m * (n - 1), m * n)))])
    v.mesh(name, [p for row in sections for p in row], faces, mat, parent, smooth=smooth)


class Corner:
    """Offsets along the axle are positive outboard on both sides."""

    def __init__(self, v, c, front, side):
        self.v, self.c = v, c
        self.front, self.s = front, side
        self.x, self.y, self.r, self.w = (
            (1.70, 0.805, 0.3525, 0.145) if front else (-1.70, 0.755, 0.355, 0.195)
        )
        label = ('左' if side > 0 else '右') + ('前' if front else '后')
        self.knuckle = (
            v.group(label + '转向节', (self.x, side * 0.662, self.r), kind='steer') if front else None
        )
        self.wheel = v.group(label + '轮', (self.x, side * self.y, self.r), self.knuckle, kind='wheel')
        self.wheel['名义胎宽 mm'] = 280 if front else 375
        self.wheel['轮胎半径 m'] = self.r

    def point(self, a, d, r, shift=0):
        return (
            self.x + r * cos(a) - shift * sin(a),
            self.s * (self.y + d),
            self.r + r * sin(a) + shift * cos(a),
        )

    def ring(self, name, profile, mat, n=64, smooth=True):
        _loft(
            self.v,
            name,
            [[self.point(tau * i / n, d, r) for d, r in profile] for i in range(n)],
            mat,
            self.wheel,
            closed=True,
            smooth=smooth,
        )

    def _mark(self, text, a, size, mat, baseline=0.277):
        """Raised, slightly oblique lettering bent onto the outboard sidewall."""
        verts, faces = [], []
        unit = size / 10
        for i, letter in enumerate(text):
            for line in _TYPE[letter]:
                for p, q in itertools.pairwise(line):
                    tangent = (Vector(q) - Vector(p)).normalized()
                    cross = Vector((-tangent.y, tangent.x))
                    k = len(verts)
                    for depth, width in ((0.0018, 0.86), (0.00015, 0.64)):
                        for xy, dx, dy in ((p, -1, -1), (q, 1, -1), (q, 1, 1), (p, -1, 1)):
                            x, y = Vector(xy) + width * (0.58 * dx * tangent + dy * cross)
                            u = ((i - len(text) / 2) * 9.35 + x + 1.5 + 0.09 * y) * unit
                            verts.append(
                                self.point(a + self.s * u / baseline, self.w - depth, baseline + y * unit)
                            )
                    faces.extend([(k, k + 1, k + 2, k + 3), (k + 7, k + 6, k + 5, k + 4)])
                    for j in range(4):
                        h = (j + 1) % 4
                        faces.append((k + j, k + h, k + 4 + h, k + 4 + j))
        self.v.mesh('胎侧压字 ' + text, verts, faces, mat, self.wheel)

    def tyre(self):
        r, w, c = self.r, self.w, self.c
        # Bead, two fine mould ridges, marking land and rounded shoulder.
        half = [
            (w - 0.026, 0.2286),
            (w - 0.011, 0.229),
            (w - 0.0065, 0.236),
            (w - 0.004, 0.245),
            (w - 0.0032, 0.248),
            (w - 0.0019, 0.2485),
            (w - 0.0018, 0.2494),
            (w - 0.0029, 0.25),
            (w - 0.001, 0.266),
            (w - 0.001, 0.303),
            (w - 0.0014, 0.314),
            (w - 0.0005, 0.3145),
            (w - 0.0008, 0.3154),
            (w - 0.0019, 0.316),
            (w - 0.003, 0.324),
            (w - 0.0055, r - 0.021),
            (w - 0.009, r - 0.014),
            (w - 0.014, r - 0.009),
            (w - 0.021, r - 0.005),
            (w - 0.03, r - 0.0025),
            (w - 0.044, r - 0.001),
            (w * 0.49, r - 0.00045),
            (w * 0.22, r - 0.0001),
        ]
        section = half + [(0, r)] + [(-d, h) for d, h in reversed(half)]
        n, m = 144, len(section)
        pts = [self.point(i * tau / n, d, h) for i in range(n) for d, h in section]
        faces = []
        # True recessed tread-depth gauges. Leave the contact patch unbroken.
        for i in range(n):
            a, b = i * m, (i + 1) % n * m
            for j in range(m):
                q = (j + 1) % m
                quad = (a + j, b + j, b + q, a + q)
                if i % 36 != 11 or j not in (20, 22, 24, 26):
                    faces.append(quad)
                    continue
                d = (section[j][0] + section[q][0]) * 0.5
                h = (section[j][1] + section[q][1]) * 0.5
                rim = len(pts)
                for depth, radius in ((0, 0.0036), (0.00045, 0.0029), (0.0039, 0.0027)):
                    for k in range(8):
                        t = (k - 1) * pi / 4
                        pts.append(
                            self.point(
                                (i + 0.5) * tau / n + radius * sin(t) / h, d + radius * cos(t), h - depth
                            )
                        )
                for k, vtx in enumerate(quad):
                    start = rim + 2 * k
                    faces.extend(
                        [
                            (vtx, quad[(k + 1) % 4], start + 1),
                            (vtx, start + 1, start),
                            (quad[(k + 1) % 4], rim + (2 * k + 2) % 8, start + 1),
                        ]
                    )
                for k in range(16):
                    u, t = rim + k, rim + (k // 8) * 8 + (k + 1) % 8
                    faces.append((u, t, t + 8, u + 8))
                faces.append(tuple(range(rim + 16, rim + 24)))
        self.v.mesh('光头胎 · 磨耗孔', pts, faces, c.tyre, self.wheel, smooth=True)
        # Continuous compound band on the outside shoulder of the slick.
        self.ring(
            '中性胎识别环',
            [(w - 0.002, 0.293), (w, 0.293), (w, 0.308), (w - 0.002, 0.308)],
            c.yellow,
            n=128,
            smooth=False,
        )
        self._mark('280/705-18' if self.front else '375/710-18', pi / 2, 0.016, c.stamp)
        self._mark('MEDIUM', -pi / 2, 0.018, c.yellow)
        code = ('F' if self.front else 'R') + ('L' if self.s > 0 else 'R')
        self._mark(code, self.s * 0.25, 0.013, c.stamp)
        # Short compound marks, alignment marks and a recessed batch stripe.
        for center in (pi / 2, -pi / 2):
            for s in (-1, 1):
                for start, length in ((0.343, 0.21), (0.576, 0.025), (0.622, 0.019)):
                    angles = [center + s * (start + length * j / 8) for j in range(9)]
                    sections = [
                        [
                            self.point(a, w - d, t)
                            for d, t in ((0.0015, 0.282), (0, 0.282), (0, 0.288), (0.0015, 0.288))
                        ]
                        for a in angles
                    ]
                    _loft(self.v, '配方识别短标', sections, c.yellow, self.wheel)
        for side in (-1, 1):
            for j in range(21):
                a = (0 if side == 1 else pi) + (j - 10) * 0.0036
                height = 0.009 if j % 5 else 0.014
                self.v.box(
                    '分模短筋',
                    self.point(a, w - 0.00095, 0.284),
                    (height, 0.0012, 0.00054),
                    c.dark,
                    rot=(0, -a, 0),
                    parent=self.wheel,
                )
        self.v.rod(
            '动平衡色点',
            self.point(2.36, w - 0.002, 0.277),
            self.point(2.36, w, 0.277),
            0.005,
            c.yellow,
            16,
            self.wheel,
        )

    def rim(self):
        w, c, v = self.w, self.c, self.v
        profile = [
            (0.027 - w, 0.214),
            (w - 0.041, 0.214),
            (w - 0.031, 0.206),
            (w - 0.023, 0.204),
            (w - 0.017, 0.207),
            (w - 0.012, 0.215),
            (w - 0.012, 0.221),
            (w - 0.015, 0.223),
            (w - 0.015, 0.226),
            (w - 0.011, 0.23),
            (w - 0.012, 0.235),
            (w - 0.016, 0.237),
            (w - 0.02, 0.235),
            (w - 0.023, 0.2286),
            (0.023 - w, 0.2286),
            (0.017 - w, 0.235),
            (0.012 - w, 0.234),
            (0.011 - w, 0.22),
        ]
        self.ring('18 英寸轮辋', profile, c.rim, 96)
        for d, h in ((w - 0.012, 0.218), (w - 0.011, 0.231)):
            self.ring(
                '切削亮边',
                [(d - 0.0008, h), (d + 0.00035, h), (d + 0.00035, h + 0.0012), (d - 0.0008, h + 0.0012)],
                c.alloy,
                96,
                False,
            )

        # A rib with tapered webs and rolled edges on each side of the Y junction.
        for i in range(10):
            a = i * tau / 10
            for side in (-1, 1):
                rows = []
                for radius, offset, hw, depth, thickness in (
                    (0.051, 0.009, 0.009, 0.049, 0.027),
                    (0.069, 0.008, 0.008, 0.045, 0.025),
                    (0.105, 0.0064, 0.0064, 0.037, 0.021),
                    (0.126, 0.009, 0.0068, 0.031, 0.019),
                    (0.157, 0.017, 0.0069, 0.026, 0.018),
                    (0.19, 0.026, 0.008, 0.021, 0.019),
                    (0.204, 0.03, 0.011, 0.018, 0.02),
                    (0.213, 0.03, 0.014, 0.017, 0.02),
                ):
                    section = [
                        (-hw + 0.002, thickness),
                        (hw - 0.002, thickness),
                        (hw, thickness - 0.003),
                        (hw, 0.004),
                        (hw - 0.001, 0.0015),
                        (hw - 0.0025, 0),
                        (-hw + 0.0025, 0),
                        (-hw + 0.001, 0.0015),
                        (-hw, 0.004),
                        (-hw, thickness - 0.003),
                    ]
                    rows.append([self.point(a, w - depth - t, radius, side * offset + b) for b, t in section])
                _loft(v, '锻镁轮辐', rows, c.rim, self.wheel)
            # Local reliefs in the hub face. The centre lock is the only wheel nut.
            aa = a + pi / 10
            v.rod(
                '轮心减重槽',
                self.point(aa, w - 0.037, 0.051),
                self.point(aa, w - 0.033, 0.051),
                0.005,
                c.black,
                10,
                self.wheel,
            )
        self.ring(
            '轮心',
            [
                (0.004, 0.035),
                (w - 0.041, 0.035),
                (w - 0.036, 0.041),
                (w - 0.034, 0.044),
                (w - 0.034, 0.054),
                (w - 0.038, 0.06),
                (w - 0.045, 0.063),
                (w - 0.066, 0.067),
                (0.006, 0.067),
            ],
            c.rim,
            56,
        )
        self.ring(
            '轮母承座',
            [(w - 0.044, 0.028), (w - 0.03, 0.028), (w - 0.03, 0.042), (w - 0.032, 0.045), (w - 0.04, 0.045)],
            c.frame,
            48,
        )
        self.ring(
            '中央快拆螺母',
            [
                (w - 0.055, 0.025),
                (w - 0.018, 0.025),
                (w - 0.015, 0.028),
                (w - 0.013, 0.032),
                (w - 0.016, 0.037),
                (w - 0.031, 0.037),
                (w - 0.032, 0.039),
                (w - 0.05, 0.039),
            ],
            c.nut,
            12,
            False,
        )
        self.ring(
            '止退卡环',
            [
                (w - 0.035, 0.022),
                (w - 0.018, 0.022),
                (w - 0.018, 0.024),
                (w - 0.02, 0.026),
                (w - 0.035, 0.026),
            ],
            c.alloy,
            36,
            False,
        )
        self.ring(
            '中心花键',
            [
                (w - 0.046, 0.014),
                (w - 0.02, 0.014),
                (w - 0.018, 0.016),
                (w - 0.018, 0.019),
                (w - 0.038, 0.019),
            ],
            c.frame,
            24,
            False,
        )
        for i in range(12):
            a = i * tau / 12
            v.box(
                '定位齿',
                self.point(a, w - 0.021, 0.019),
                (0.004, 0.009, 0.003),
                c.alloy,
                rot=(0, -a, 0),
                parent=self.wheel,
            )
        for i in (0, 1):
            a = 0.74 + pi * i
            v.box(
                '保险锁舌',
                self.point(a, w - 0.0155, 0.023),
                (0.01, 0.006, 0.009),
                c.alloy,
                0.001,
                (0, -a, 0),
                self.wheel,
                1,
            )
        v.rod('轴心', self.point(0, -w, 0), self.point(0, w - 0.033, 0), 0.029, c.black, 28, self.wheel)
        a = -pi * 0.7
        v.rod(
            '气门嘴',
            self.point(a, w - 0.037, 0.216),
            self.point(a, w - 0.027, 0.19),
            0.004,
            c.alloy,
            10,
            self.wheel,
        )
        v.rod(
            '气门帽',
            self.point(a, w - 0.029, 0.197),
            self.point(a, w - 0.026, 0.187),
            0.0055,
            c.frame,
            8,
            self.wheel,
        )

    def brakes(self):
        v, c, w = self.v, self.c, self.w
        r = 0.17 if self.front else 0.139
        # The rotor and central bell spin. The saddle and cooling duct steer only.
        self.ring(
            '碳盘内侧', [(-0.029, 0.073), (-0.029, r), (-0.019, r), (-0.019, 0.073)], c.brake, 72, False
        )
        self.ring('碳盘外侧', [(-0.007, 0.073), (-0.007, r), (0.003, r), (0.003, 0.073)], c.brake, 72, False)
        for t in (0.086, r - 0.008):
            self.ring(
                '碳盘摩擦带',
                [(0.002, t), (0.0032, t), (0.0032, t + 0.0015), (0.002, t + 0.0015)],
                c.pad,
                72,
                False,
            )
        self.ring(
            '制动盘帽', [(-0.032, 0.027), (0.009, 0.027), (0.009, 0.081), (-0.032, 0.081)], c.frame, 32, False
        )
        for j in range(52):
            a = j * tau / 52
            v.box(
                '通风叶片',
                self.point(a, -0.013, r - 0.031),
                (0.058, 0.014, 0.004),
                c.frame,
                rot=(0, 0.22 - a, 0),
                parent=self.wheel,
            )
        for i in range(9):
            a = tau * i / 9
            v.rod(
                '盘帽螺钉',
                self.point(a, 0.008, 0.072),
                self.point(a, 0.012, 0.072),
                0.0048,
                c.alloy,
                6,
                self.wheel,
            )
        saddle = [
            (-0.061, r - 0.052),
            (-0.033, r - 0.052),
            (-0.033, r + 0.005),
            (0.007, r + 0.005),
            (0.007, r - 0.052),
            (0.035, r - 0.052),
            (0.035, r + 0.014),
            (0.018, r + 0.026),
            (-0.05, r + 0.026),
            (-0.061, r + 0.015),
        ]
        a = pi if self.front else 0
        _loft(
            v,
            '六活塞卡钳',
            [[self.point(a + t * 0.13, d, h) for d, h in saddle] for t in range(-4, 5)],
            c.clamp,
            self.knuckle,
        )
        for j in (-1, 0, 1):
            v.rod(
                '活塞端盖',
                self.point(a + j * 0.32, 0.034, r - 0.022),
                self.point(a + j * 0.32, 0.042, r - 0.022),
                0.018,
                c.rim,
                12,
                self.knuckle,
            )
            v.rod(
                '卡钳螺钉',
                self.point(a + j * 0.32, 0.041, r - 0.022),
                self.point(a + j * 0.32, 0.044, r - 0.022),
                0.006,
                c.alloy,
                6,
                self.knuckle,
            )
        v.tube(
            '制动液管',
            [self.point(a + t, 0.039, r + 0.004) for t in (-0.42, -0.31, -0.16, 0, 0.16, 0.31, 0.42)],
            0.0026,
            c.alloy,
            self.knuckle,
        )
        for t in (-0.42, 0.42):
            v.rod(
                '油嘴',
                self.point(a + t, 0.032, r + 0.004),
                self.point(a + t, 0.044, r + 0.004),
                0.005,
                c.frame,
                6,
                self.knuckle,
            )
        v.rod(
            '内侧隔热鼓',
            self.point(0, -0.013 - w, 0),
            self.point(0, -0.075, 0),
            0.2,
            c.carbon,
            48,
            self.knuckle,
        )
        v.rod(
            '卡钳支座',
            self.point(a, -0.096, r - 0.025),
            self.point(a, -0.048, r - 0.025),
            0.024,
            c.carbon,
            12,
            self.knuckle,
        )
        # Scoop with a flared, recessed mouth and two internal vanes. No wheel arch.
        inlet = [
            (0.161, -0.057 - w, 0.109, 0.033, 0.051),
            (0.186, -0.057 - w, 0.109, 0.036, 0.054),
            (0.189, -0.057 - w, 0.109, 0.038, 0.056),
            (0.187, -0.057 - w, 0.109, 0.041, 0.059),
            (0.142, -0.052 - w, 0.102, 0.042, 0.057),
            (0.103, -0.018 - w, 0.097, 0.035, 0.052),
            (0.084, 0.011 - w, 0.094, 0.021, 0.047),
        ]
        sections = []
        for x, d, z, width, height in inlet:
            sections.append(
                [
                    (self.x + x, self.s * (self.y + d + j * width), self.r + z + k * height)
                    for j, k in (
                        (-1, -0.66),
                        (-0.63, -1),
                        (0.81, -1),
                        (1, -0.74),
                        (1, 0.69),
                        (0.68, 1),
                        (-0.7, 1),
                        (-1, 0.79),
                    )
                ]
            )
        _loft(v, '制动进气风道', sections, c.carbon, self.knuckle)
        y = self.s * (self.y - w - 0.057)
        v.box(
            '进气口内衬',
            (self.x + 0.162, y, self.r + 0.109),
            (0.006, 0.069, 0.097),
            c.black,
            0.002,
            parent=self.knuckle,
            segments=1,
        )
        for i in range(-5, 6):
            v.box(
                '防石网竖肋',
                (self.x + 0.168, y + i * 0.006, self.r + 0.109),
                (0.003, 0.0009, 0.099),
                c.frame,
                parent=self.knuckle,
            )
        for i in range(-6, 7):
            v.box(
                '防石网横肋',
                (self.x + 0.168, y, self.r + 0.109 + i * 0.007),
                (0.003, 0.068, 0.0009),
                c.frame,
                parent=self.knuckle,
            )
        for h in (0.088, 0.13):
            v.box(
                '导流叶片',
                (self.x + 0.178, y, self.r + h),
                (0.016, 0.073, 0.002),
                c.frame,
                parent=self.knuckle,
            )
        for i in range(3):
            v.box(
                '轮内导流鳍',
                (self.x - 0.125, self.s * (self.y - w - 0.023), self.r - 0.037 * i),
                (0.16, 0.04, 0.006),
                c.carbon,
                rot=(0, -0.11, 0),
                parent=self.knuckle,
            )

    def suspension(self):
        x, z, s, c, v = self.x, self.r, self.s, self.c, self.v
        end = self.y - self.w - 0.014

        def blade(name, a, b, chord, thickness):
            # Flat carbon suspension members with elliptical leading edges.
            direction = (Vector(b) - Vector(a)).normalized()
            edge = direction.cross(Vector((0, 0, 1))).normalized()
            normal = edge.cross(direction)
            section = [
                (1, 0.04),
                (0.11, 0.86),
                (-0.49, 1),
                (-0.9, 0.63),
                (-1, 0),
                (-0.9, -0.63),
                (-0.49, -1),
                (0.11, -0.86),
                (1, -0.04),
            ]
            rows = []
            for f, width in ((0, 0.8), (0.16, 1), (0.82, 1), (0.96, 0.61), (1, 0.35)):
                p = Vector(a).lerp(Vector(b), f)
                rows.append([p + u * chord * width * edge + t * thickness * normal for u, t in section])
            _loft(v, name, rows, c.carbon)
            for f, t, radius, metal in (
                (0.84, 0.966, 0.014, c.frame),
                (0.962, 0.986, 0.015, c.alloy),
                (0.985, 1, 0.0115, c.frame),
            ):
                v.rod(
                    '连杆端套', Vector(a).lerp(Vector(b), f), Vector(a).lerp(Vector(b), t), radius, metal, 12
                )

        for height, upper in ((z - 0.124, False), (z + 0.112, True)):
            pivot = (x, s * end, height)
            v.rod(
                '双叉臂球头',
                (x, s * (end - 0.019), height),
                (x, s * (end + 0.025), height),
                0.029,
                c.frame,
                12,
                self.knuckle,
            )
            v.rod(
                '球头压盖',
                (x, s * (end - 0.023), height),
                (x, s * (end - 0.017), height),
                0.019,
                c.alloy,
                16,
                self.knuckle,
            )
            v.rod(
                '球头螺栓',
                (x, s * (end - 0.029), height),
                (x, s * (end - 0.022), height),
                0.012,
                c.frame,
                6,
                self.knuckle,
            )
            for sign in (-1, 1):
                base = (0.436 if upper else 0.241) if self.front else (0.427 if upper else 0.155)
                # The upper forward pick-up must sit below the sloping nose skin.
                if self.front and upper and sign > 0:
                    base = 0.365
                attach = (x + sign * (0.27 if upper else 0.256), s * 0.09, base + sign * 0.016)
                blade('上叉臂' if upper else '下叉臂', attach, pivot, 0.04, 0.011)
        blade('悬挂推杆', (x - 0.134, s * 0.092, 0.461), (x + 0.004, s * end, z - 0.128), 0.022, 0.013)
        blade(
            '转向连杆' if self.front else '束角杆',
            (x + 0.198, s * 0.092, z - 0.011),
            (x + 0.112, s * (end + 0.038), z - 0.027),
            0.025,
            0.01,
        )
        if not self.front:
            v.rod('半轴', (x, s * 0.08, z), (x, s * (end + 0.038), z), 0.023, c.carbon)
            for i in range(4):
                y = end - 0.092 + 0.022 * i
                v.rod('万向节护套', (x, s * y, z), (x, s * (y + 0.018), z), 0.037 + i * 0.003, c.dark, 12)


def build(v):
    c = SimpleNamespace(
        tyre=v.mat('比赛胎橡胶', '242429', roughness=0.73),
        yellow=v.mat('中性胎色标', 'EFBD31', roughness=0.59),
        stamp=v.mat('胎侧字模', '525252', roughness=0.66),
        dark=v.mat('防尘橡胶', '292A2E', roughness=0.68),
        carbon=v.mat('悬挂碳纤维', '1D2025', 0.26, 0.295),
        black=v.mat('风道深黑', '08090B', roughness=0.69),
        rim=v.mat('锻镁轮辋', '565A5E', 0.81, 0.236),
        alloy=v.mat('机加工亮边', 'A3A8AB', 0.86, 0.225),
        nut=v.mat('钛合金轮母', '806145', 0.77, 0.275),
        brake=v.mat('制动碳盘', '3E3D40', 0.34, 0.48),
        pad=v.mat('制动磨合面', '4F4D49', 0.38, 0.49),
        frame=v.mat('枪灰合金', '383B42', 0.52, 0.41),
        clamp=v.mat('钛色卡钳', '8B7357', 0.67, 0.31),
    )
    for front in (True, False):
        for side in (-1, 1):
            corner = Corner(v, c, front, side)
            corner.tyre()
            corner.rim()
            corner.brakes()
            corner.suspension()
