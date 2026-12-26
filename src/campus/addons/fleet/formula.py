# SPDX-License-Identifier: MIT
"""Five Mountains 26. A campus livery and original 2026-style open-wheel study.

+X towards nose. Axles at +/-1.70 m. Official seal optional. No factory CAD.
"""

import itertools
from math import ceil, copysign, cos, sin, tau
from types import SimpleNamespace

from . import formula_cockpit, formula_wheels, formula_wings
from .formula_graphics import Surface, decal_material


def _subdivide(rows, cyclic=False):
    """Chaikin corner cutting. Preserve the hard ends of every open section."""
    result = [] if cyclic else [rows[0]]
    for a, b in zip(rows, rows[1:] + (rows[:1] if cyclic else [])):
        result.extend(tuple(u + (v - u) * w for u, v in zip(a, b)) for w in (0.18, 0.82))
    if not cyclic:
        result.append(rows[-1])
    return result


def _loft(v, name, rows, mat, power=0.59, section=None, smooth=1):
    """Loft transverse sections at stations (X, bottom, top, Y centre, half width)."""
    if section is None:

        def curve(x):
            return copysign(abs(x) ** power, x)

        section = [(curve(cos(i * tau / 64)), (1 + curve(sin(i * tau / 64))) / 2) for i in range(64)]
    else:
        section = _subdivide(section, True)
    for _ in range(smooth):
        rows = _subdivide(rows)
    pts, faces = [], []
    n = len(section)
    for i, (x, lo, hi, y, w) in enumerate(rows):
        pts.extend((x, y + w * u, lo + (hi - lo) * t) for u, t in section)
        if i:
            for j in range(n):
                a, b = i * n + j, i * n + (j + 1) % n
                faces.append((a - n, b - n, b, a))
    faces += [tuple(range(n)), tuple(range(len(pts) - n, len(pts)))]
    obj = v.mesh(name, pts, faces, mat, smooth=True)
    for face in obj.data.polygons[-2:]:
        face.use_smooth = False
    return obj


def _ribbon(v, name, surface, profile, mat, lift=0.0011):
    """Conformal tapered stripes. Each station is (u, v, full width)."""
    faces, pts = [], []
    smooth = _subdivide(_subdivide(profile))
    steps = [smooth[0]]
    for a, b in itertools.pairwise(smooth):
        n = max(1, ceil(abs(a[0] - b[0]) / 0.008))
        steps.extend(tuple(u + (w - u) * j / n for u, w in zip(a, b)) for j in range(1, n + 1))
    m = max(1, ceil(max(r[2] for r in profile) / 0.008))
    for j, (x, z, width) in enumerate(steps):
        pts.extend(surface.point(x, z + (k / m - 0.5) * width, lift) for k in range(m + 1))
        if j:
            for k in range(m):
                a = (m + 1) * j + k
                faces.append((a - m - 1, a, a + 1, a - m))
    mesh = v.mesh(name, pts, faces, mat, smooth=True).data
    if mesh.polygons[0].normal.dot(surface.n) < 0:
        mesh.flip_normals()


def _fastener(v, c, surf, u, t, r=0.005):
    pt = surf.point(u, t, 0.0002)
    axis = surf.n
    v.rod('快卸扣底座', pt - axis * 0.002, pt + axis * 0.0013, r * 1.34, c.dark, 16)
    v.rod('钛快卸扣', pt, pt + axis * 0.0017, r, c.silver, 16)
    v.rod('快卸扣内六角', pt + axis * 0.0011, pt + axis * 0.0021, r * 0.47, c.black, 6)


def _plate(v, name, outline, y, thick, mat, bevel=0):
    n = len(outline)
    verts = [(x, y + dy, z) for dy in (-thick / 2, thick / 2) for x, z in outline]
    faces = [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
    faces += [tuple(range(n)), tuple(range(n, 2 * n))]
    return v.mesh(name, verts, faces, mat, bevel=bevel)


def _chassis(v, c):
    # Keep the opening in the tub between the two longitudinal crash rails.
    _loft(
        v,
        '单体壳底座',
        [
            (-2.209, 0.133, 0.392, 0, 0.096),
            (-2.09, 0.116, 0.465, 0, 0.125),
            (-1.89, 0.106, 0.494, 0, 0.142),
            (-1.48, 0.08, 0.512, 0, 0.151),
            (-1.24, 0.064, 0.51, 0, 0.19),
            (-0.56, 0.057, 0.388, 0, 0.272),
            (-0.08, 0.057, 0.296, 0, 0.291),
            (0.579, 0.057, 0.306, 0, 0.274),
            (0.945, 0.086, 0.345, 0, 0.201),
            (1.24, 0.199, 0.369, 0, 0.155),
        ],
        c.carbon,
    )
    nose = _loft(
        v,
        '前防撞锥与车鼻',
        [
            (0.647, 0.112, 0.571, 0, 0.242),
            (0.763, 0.122, 0.638, 0, 0.296),
            (0.905, 0.142, 0.655, 0, 0.279),
            (1.11, 0.187, 0.654, 0, 0.249),
            (1.37, 0.205, 0.611, 0, 0.195),
            (1.588, 0.228, 0.556, 0, 0.155),
            (1.803, 0.235, 0.497, 0, 0.141),
            (2.017, 0.224, 0.43, 0, 0.123),
            (2.35, 0.196, 0.323, 0, 0.096),
            (2.593, 0.15, 0.247, 0, 0.086),
            (2.682, 0.143, 0.218, 0, 0.08),
            (2.718, 0.152, 0.203, 0, 0.069),
            (2.736, 0.17, 0.19, 0, 0.05),
        ],
        c.paint,
        power=0.57,
        smooth=2,
    )
    top = Surface(nose, (1.421, 0, 0.589), (0, 1, 0), (-1, 0, 0.22))
    top.seal(v, c, 0.104)
    digits = Surface(nose, (1.903, 0, 0.485), (0, 1, 0), (-1, 0, 0.31))
    digits.type(v, '26', (0, 0), 0.173, 0.203, c.ivory, skew=0.15, weight=0.008)
    digits.type(v, 'W U S H A N', (0, 0.134), 0.143, 0.023, c.gold, skew=0)
    # Two pairs of tapering stripes along the shoulders of the crash structure.
    for s in (-1, 1):
        surf = Surface(nose, (0, 0, 0.4), (1, 0, 0), (0, 1, 0))
        profile = [
            (0.926, 0.218, 0.004),
            (1.134, 0.184, 0.013),
            (1.368, 0.148, 0.019),
            (1.619, 0.129, 0.018),
            (1.82, 0.119, 0.017),
            (2.024, 0.105, 0.015),
            (2.332, 0.081, 0.011),
            (2.573, 0.066, 0.007),
            (2.68, 0.054, 0.001),
        ]
        for dy, ratio, mat in ((0, 0.75, c.gold), (-0.012, 0.21, c.ivory)):
            _ribbon(v, '鼻锥双线', surf, [(x, s * (y + dy), w * ratio) for x, y, w in profile], mat)
        for x, y in [(1.028, 0.145), (1.176, 0.113), (2.177, 0.064), (2.479, 0.04)]:
            _fastener(v, c, surf, x, y * s)
        side = Surface(nose, (1.414, 0, 0), (-s, 0, 0), (0, 0, 1))
        for z, w, mat in [(0.308, 0.056, c.dark), (0.341, 0.003, c.gold)]:
            _ribbon(
                v,
                '车鼻侧带',
                side,
                [
                    (-s * (x - 1.414), z + d, w * r)
                    for x, d, r in [
                        (0.965, -0.033, 0.5),
                        (1.26, 0.02, 1),
                        (1.782, 0, 0.98),
                        (2.255, -0.071, 0.22),
                    ]
                ],
                mat,
            )
        side.type(v, 'WS-26', (-s * (1.078 - 1.414), 0.508), 0.145, 0.032, c.ivory, skew=0.12)
        for x in (0.955, 1.231):
            seam = [side.point(-s * (x - 1.414), 0.36 + i * 0.016) for i in range(15)]
            v.tube('前舱检修缝', seam, 0.0011, c.dark)
        _loft(
            v,
            '座舱防撞边梁',
            [
                (x, lo, hi, y * s, w)
                for x, lo, hi, y, w in [
                    (-0.44, 0.219, 0.623, 0.211, 0.08),
                    (-0.167, 0.216, 0.689, 0.222, 0.091),
                    (0.143, 0.232, 0.649, 0.242, 0.084),
                    (0.484, 0.21, 0.627, 0.242, 0.078),
                    (0.67, 0.18, 0.636, 0.216, 0.093),
                    (0.829, 0.157, 0.634, 0.167, 0.118),
                ]
            ],
            c.paint,
            power=0.45,
        )
        v.tube(
            '座舱碳纤边框',
            [
                (-0.205, 0.179 * s, 0.651),
                (0.044, 0.192 * s, 0.649),
                (0.334, 0.203 * s, 0.627),
                (0.59, 0.196 * s, 0.616),
                (0.72, 0.166 * s, 0.619),
                (0.762, 0.095 * s, 0.634),
                (0.765, 0, 0.636),
            ],
            0.017,
            c.carbon,
            n=12,
        )
    v.rod('测压管', (1.279, 0, 0.63), (1.28, 0, 0.76), 0.004, c.silver)
    v.rod('皮托管头', (1.272, 0, 0.76), (1.355, 0, 0.76), 0.0043, c.silver)
    v.rod('通信天线', (1.082, 0, 0.642), (1.071, 0, 0.793), 0.0028, c.carbon)
    _loft(
        v,
        '平底板与扩散器',
        [
            (-2.126, 0.154, 0.174, 0, 0.518),
            (-2.037, 0.124, 0.151, 0, 0.524),
            (-1.72, 0.073, 0.109, 0, 0.529),
            (-1.39, 0.036, 0.074, 0, 0.548),
            (-1.223, 0.029, 0.069, 0, 0.714),
            (-1.137, 0.028, 0.066, 0, 0.764),
            (0.571, 0.028, 0.069, 0, 0.764),
            (0.912, 0.033, 0.088, 0, 0.753),
            (1.052, 0.037, 0.098, 0, 0.539),
            (1.139, 0.038, 0.08, 0, 0.098),
        ],
        c.carbon,
        power=0.25,
    )
    for y in [-0.51, -0.377, -0.216, 0, 0.216, 0.377, 0.51]:
        _plate(
            v,
            '扩散器纵鳍',
            [(-2.126, 0.16), (-1.36, 0.066), (-1.39, 0.036), (-2.074, 0.041), (-2.126, 0.063)],
            y,
            0.008,
            c.carbon,
            0.002,
        )
    v.box('底部耐磨板', (0, 0, 0.026), (2.28, 0.285, 0.012), c.skid, 0.004)
    for s in (-1, 1):
        for j in range(3):
            _plate(
                v,
                '前轮尾流导板',
                [
                    (0.918, 0.061),
                    (0.925, 0.276 - 0.038 * j),
                    (0.878, 0.293 - 0.037 * j),
                    (0.746, 0.234 - 0.031 * j),
                    (0.542, 0.065),
                ],
                s * (0.753 - j * 0.132),
                0.013,
                c.carbon,
                0.004,
            )
        v.tube(
            '底板卷边',
            [
                (-1.304, s * 0.632, 0.064),
                (-1.14, s * 0.752, 0.069),
                (-0.63, s * 0.76, 0.078),
                (0.201, s * 0.761, 0.071),
                (0.821, s * 0.75, 0.074),
            ],
            0.012,
            c.carbon,
        )


def _pods(v, c):
    # Deep undercut, near-vertical graphic zone and a hollow top channel.
    profile = [
        (-0.97, 0.014),
        (-0.46, 0.005),
        (-0.063, 0.042),
        (0.23, 0.112),
        (0.51, 0.248),
        (0.768, 0.338),
        (0.921, 0.392),
        (0.986, 0.452),
        (1, 0.51),
        (1, 0.81),
        (0.993, 0.862),
        (0.964, 0.93),
        (0.914, 0.981),
        (0.798, 0.986),
        (0.624, 0.937),
        (0.316, 0.855),
        (-0.066, 0.81),
        (-0.345, 0.824),
        (-0.706, 0.933),
        (-0.869, 0.987),
        (-0.96, 0.955),
        (-1, 0.15),
    ]
    for s in (-1, 1):

        def series(rows, *, s=s):
            return [(x, lo, hi, s * (a + b) / 2, s * (b - a) / 2) for x, lo, hi, a, b in rows]

        pod = _loft(
            v,
            '下切侧箱',
            series(
                [
                    (-1.573, 0.257, 0.451, 0.085, 0.211),
                    (-1.39, 0.173, 0.499, 0.096, 0.276),
                    (-1.226, 0.094, 0.49, 0.095, 0.356),
                    (-1.041, 0.075, 0.474, 0.076, 0.488),
                    (-0.879, 0.068, 0.507, 0.095, 0.614),
                    (-0.722, 0.067, 0.55, 0.12, 0.703),
                    (-0.65, 0.072, 0.565, 0.124, 0.722),
                    (-0.577, 0.071, 0.597, 0.118, 0.727),
                    (-0.053, 0.128, 0.633, 0.134, 0.727),
                    (0.083, 0.179, 0.642, 0.13, 0.727),
                    (0.21, 0.25, 0.649, 0.141, 0.71),
                    (0.323, 0.312, 0.656, 0.194, 0.676),
                    (0.47, 0.368, 0.657, 0.213, 0.633),
                    (0.544, 0.469, 0.628, 0.226, 0.575),
                ]
            ),
            c.paint,
            section=profile,
            smooth=2,
        )
        side = Surface(pod, (0, s * 0.61, 0), (-s, 0, 0), (0, 0, 1))

        def band(profile, mat, dy=0, amount=1, *, s=s, side=side):
            _ribbon(v, '侧箱流线', side, [(-s * x, z + dy, w * amount) for x, z, w in profile], mat)

        # Sweep from the trailing edge of the side inlet to the coke-bottle waist.
        swoop = [
            (-1.187, 0.37, 0.002),
            (-1.022, 0.378, 0.017),
            (-0.891, 0.398, 0.025),
            (-0.736, 0.447, 0.029),
            (-0.596, 0.49, 0.023),
            (-0.356, 0.517, 0.012),
            (-0.078, 0.545, 0.009),
            (0.217, 0.58, 0.006),
            (0.375, 0.608, 0.002),
        ]
        band(swoop, c.gold)
        band(swoop, c.ivory, 0.021, 0.28)
        band(
            [
                (-0.872, 0.309, 0.001),
                (-0.661, 0.273, 0.024),
                (-0.565, 0.266, 0.05),
                (-0.202, 0.269, 0.104),
                (0.044, 0.324, 0.106),
                (0.264, 0.426, 0.071),
                (0.429, 0.542, 0.002),
            ],
            c.dark,
        )
        band(
            [
                (-0.778, 0.312, 0.001),
                (-0.661, 0.295, 0.004),
                (-0.565, 0.297, 0.005),
                (-0.202, 0.327, 0.009),
                (0.044, 0.381, 0.009),
                (0.264, 0.465, 0.006),
                (0.429, 0.547, 0.001),
            ],
            c.gold,
        )
        side.type(v, 'SCAU', (0.29 * s, 0.438), 0.467, 0.092, c.ivory, skew=0.21, weight=0.009, spacing=1.11)
        side.type(
            v,
            'SOUTH CHINA AGRICULTURAL UNIVERSITY',
            (0.303 * s, 0.368),
            0.457,
            0.014,
            c.ivory,
            skew=0,
            spacing=1.09,
        )
        for x, z in [(-0.585, 0.411), (-0.585, 0.323), (0.039, 0.423), (0.039, 0.501)]:
            _fastener(v, c, side, -x * s, z, 0.004)
        # Intake lip, rolled lower edge, splitter and recessed cooler core.
        _loft(
            v,
            '冷却风道',
            series(
                [
                    (0.449, 0.37, 0.633, 0.248, 0.65),
                    (0.52, 0.39, 0.635, 0.266, 0.661),
                    (0.582, 0.417, 0.628, 0.27, 0.657),
                    (0.61, 0.444, 0.611, 0.288, 0.643),
                ]
            ),
            c.carbon,
            power=0.57,
        )
        _loft(
            v,
            '散热器暗腔',
            series([(0.601, 0.445, 0.606, 0.305, 0.632), (0.616, 0.45, 0.6, 0.308, 0.629)]),
            c.black,
            power=0.49,
        )
        _loft(
            v,
            '进气道上唇',
            series(
                [
                    (0.296, 0.585, 0.633, 0.228, 0.655),
                    (0.463, 0.597, 0.659, 0.213, 0.674),
                    (0.552, 0.603, 0.649, 0.241, 0.662),
                    (0.63, 0.592, 0.631, 0.239, 0.649),
                    (0.683, 0.591, 0.607, 0.248, 0.611),
                    (0.696, 0.591, 0.598, 0.284, 0.566),
                ]
            ),
            c.paint,
            power=0.47,
            smooth=2,
        )
        for j in range(18):
            y = s * (0.341 + j * 0.015)
            v.rod('散热片', (0.616, y, 0.464), (0.616, y, 0.597), 0.0017, c.rad, 6)
        for j in range(6):
            z = 0.472 + j * 0.022
            v.rod('散热网', (0.617, s * 0.326, z), (0.617, s * 0.61, z), 0.001, c.rad, 6)
        v.tube(
            '镜架',
            [
                (0.624, 0.248 * s, 0.622),
                (0.618, 0.317 * s, 0.649),
                (0.62, 0.407 * s, 0.685),
                (0.605, 0.52 * s, 0.698),
            ],
            0.009,
            c.carbon,
        )
        v.rod('镜座', (0.565, 0.556 * s, 0.614), (0.591, 0.556 * s, 0.715), 0.009, c.carbon)
        _loft(
            v,
            '镜壳',
            series(
                [
                    (0.552, 0.691, 0.749, 0.44, 0.64),
                    (0.579, 0.687, 0.754, 0.427, 0.655),
                    (0.615, 0.688, 0.748, 0.433, 0.65),
                    (0.647, 0.7, 0.74, 0.456, 0.634),
                    (0.661, 0.718, 0.729, 0.48, 0.622),
                ]
            ),
            c.dark,
        )
        v.box('防眩镜面', (0.549, 0.54 * s, 0.72), (0.007, 0.174, 0.043), c.mirror, 0.003)
        v.box('镜壳窄翼', (0.592, 0.535 * s, 0.686), (0.102, 0.268, 0.007), c.carbon, 0.003)
        v.rod('镜壳边线', (0.626, 0.459 * s, 0.738), (0.626, 0.633 * s, 0.738), 0.002, c.gold)


def _spine(v, c):
    # Build up the monocoque beside the headrest to seat both halo sockets.
    # Separate left/right shells keep the opening clear of the driver's head.
    for s in (-1, 1):
        _loft(
            v,
            '座舱后肩整流罩',
            [
                (-0.742, 0.553, 0.636, s * 0.151, 0.044),
                (-0.56, 0.544, 0.684, s * 0.166, 0.071),
                (-0.39, 0.57, 0.728, s * 0.174, 0.105),
                (-0.24, 0.573, 0.746, s * 0.2, 0.108),
                (-0.169, 0.573, 0.752, s * 0.219, 0.092),
                (-0.103, 0.574, 0.755, s * 0.267, 0.055),
                (-0.064, 0.576, 0.757, s * 0.279, 0.051),
                (-0.019, 0.59, 0.758, s * 0.296, 0.041),
                (0.053, 0.606, 0.763, s * 0.303, 0.037),
                (0.071, 0.611, 0.758, s * 0.304, 0.036),
                (0.087, 0.613, 0.738, s * 0.305, 0.035),
                (0.108, 0.617, 0.692, s * 0.302, 0.033),
                (0.127, 0.621, 0.663, s * 0.301, 0.031),
            ],
            c.paint,
            power=0.5,
            smooth=2,
        )

    _loft(
        v,
        '动力舱',
        [
            (-2.084, 0.316, 0.488, 0, 0.109),
            (-1.79, 0.283, 0.545, 0, 0.127),
            (-1.429, 0.246, 0.573, 0, 0.157),
            (-1.14, 0.181, 0.618, 0, 0.181),
            (-0.819, 0.204, 0.648, 0, 0.221),
            (-0.519, 0.214, 0.656, 0, 0.272),
            (-0.214, 0.203, 0.654, 0, 0.296),
            (-0.127, 0.239, 0.61, 0, 0.235),
        ],
        c.dark,
        smooth=2,
    )
    hood = _loft(
        v,
        '发动机盖脊线',
        [
            (-1.751, 0.46, 0.562, 0, 0.043),
            (-1.453, 0.449, 0.616, 0, 0.078),
            (-1.287, 0.46, 0.683, 0, 0.106),
            (-1.08, 0.464, 0.764, 0, 0.12),
            (-0.824, 0.473, 0.902, 0, 0.124),
            (-0.641, 0.493, 0.97, 0, 0.138),
            (-0.55, 0.506, 0.992, 0, 0.149),
            (-0.437, 0.518, 1.021, 0, 0.155),
            (-0.326, 0.525, 1.05, 0, 0.155),
            (-0.24, 0.532, 1.061, 0, 0.149),
            (-0.153, 0.543, 1.059, 0, 0.142),
            (-0.115, 0.587, 1.04, 0, 0.136),
            (-0.096, 0.61, 0.999, 0, 0.118),
        ],
        c.paint,
        power=0.412,
        smooth=2,
    )
    _plate(
        v,
        '鲨鱼鳍',
        [
            (-1.699, 0.51),
            (-1.584, 0.824),
            (-1.558, 0.85),
            (-1.113, 0.935),
            (-0.896, 0.968),
            (-0.642, 0.987),
            (-0.397, 0.989),
            (-0.395, 0.756),
            (-0.565, 0.577),
        ],
        0,
        0.016,
        c.paint,
        0.003,
    )
    _plate(
        v,
        '鳍顶描金',
        [(-1.552, 0.85), (-1.112, 0.934), (-0.896, 0.967), (-0.908, 0.956), (-1.56, 0.838)],
        0,
        0.017,
        c.gold,
    )
    for s in (-1, 1):
        side = Surface(hood, (0, s * 0.138, 0), (-s, 0, 0), (0, 0, 1))
        seal = Surface(hood, (-0.426, s * 0.138, 0.892), (-s, 0, 0), (0, 0, 1))
        if c.emblem:
            seal.seal(v, c, 0.126)
        else:
            seal.type(v, 'SCAU', (0, 0), 0.236, 0.058, c.ivory, skew=0.16)
        for dz, width, mat in [(0, 0.008, c.gold), (-0.012, 0.004, c.ivory)]:
            _ribbon(
                v,
                '发动机舱分色',
                side,
                [
                    (s * x, z + dz, w * width)
                    for x, z, w in [
                        (0.133, 0.675, 0.23),
                        (0.397, 0.662, 0.54),
                        (0.559, 0.678, 0.82),
                        (0.647, 0.741, 1.17),
                        (0.78, 0.853, 0.42),
                    ]
                ],
                mat,
            )
        for x, z in [(-0.219, 0.747), (-0.219, 0.869), (-0.568, 0.746), (-0.584, 0.844)]:
            _fastener(v, c, side, -x * s, z, 0.004)
        v.rod('舱盖固定销', (-0.583, s * 0.136, 0.799), (-0.583, s * 0.151, 0.799), 0.009, c.dark)
        mark = [side.point(-s * x, z) for x, z in [(-0.607, 0.815), (-0.583, 0.852), (-0.559, 0.815)]]
        v.tube('断电警示三角', mark, 0.0023, c.gold, n=8, cyclic=True)
        v.tube(
            '闪电',
            [
                side.point(-s * x, z)
                for x, z in [(-0.58, 0.838), (-0.587, 0.831), (-0.578, 0.831), (-0.584, 0.821)]
            ],
            0.0018,
            c.gold,
        )
        # Recessed cooling slits with thin flared trailing lips.
        for j in range(10):
            x = -0.977 + j * 0.044
            y = s * (0.161 + 0.010 * j)
            z = 0.586 + 0.004 * j
            v.box('散热百叶暗部', (x, y, z), (0.027, 0.107, 0.011), c.black, 0.004, (-0.26 * s, 0, s * 0.22))
            v.box(
                '散热百叶上唇',
                (x + 0.011, y, z + 0.005),
                (0.014, 0.109, 0.009),
                c.carbon,
                0.004,
                (-0.26 * s, -0.26, s * 0.22),
            )
        # Narrow endplate carries the competition number on both sides.
        plate = _plate(
            v,
            '号码底',
            [(-1.611, 0.634), (-1.553, 0.836), (-1.036, 0.93), (-1.186, 0.66)],
            s * 0.009,
            0.003,
            c.dark,
        )
        on_fin = Surface(plate, (-1.371, s * 0.01, 0.76), (-s, 0, 0), (0, 0, 1))
        on_fin.type(v, '26', (0, 0), 0.228, 0.147, c.ivory, skew=0.17, weight=0.012)
        for i in range(3):
            x = -1.177 - i * 0.014
            _plate(
                v,
                '鳍侧斜线',
                [(x, 0.824), (x + 0.008, 0.825), (x + 0.055, 0.855), (x + 0.047, 0.854)],
                s * 0.0112,
                0.001,
                c.gold,
            )
    _loft(
        v,
        '高位进气外框',
        [
            (-0.204, 0.805, 1.059, 0, 0.141),
            (-0.134, 0.813, 1.052, 0, 0.144),
            (-0.083, 0.832, 1.045, 0, 0.129),
            (-0.058, 0.848, 1.032, 0, 0.12),
        ],
        c.carbon,
        power=0.86,
    )
    _loft(
        v,
        '进气内腔',
        [(-0.067, 0.857, 1.019, 0, 0.107), (-0.055, 0.859, 1.016, 0, 0.105)],
        c.black,
        power=0.85,
    )
    for s in (-1, 1):
        v.rod('进气分流筋', (-0.054, 0.011 * s, 0.858), (-0.054, 0.057 * s, 1.013), 0.0036, c.carbon)
    v.box('车载摄像机支架', (-0.199, 0, 1.069), (0.091, 0.065, 0.061), c.carbon, 0.013)
    _loft(
        v,
        'T 型摄像机',
        [
            (-0.255, 1.084, 1.113, 0, 0.094),
            (-0.206, 1.08, 1.128, 0, 0.119),
            (-0.15, 1.08, 1.1285, 0, 0.122),
            (-0.13, 1.087, 1.12, 0, 0.114),
        ],
        c.carbon,
        power=0.43,
    )
    for s in (-1, 1):
        v.rod('车载镜头', (-0.14, s * 0.063, 1.104), (-0.126, s * 0.063, 1.104), 0.014, c.mirror, 32)
        v.box('摄像机端条', (-0.179, s * 0.12, 1.104), (0.03, 0.007, 0.026), c.gold, 0.003)
    for j in range(7):
        x = -2.214 + 0.026 * j
        v.rod(
            '高温尾管',
            (x, 0.0, 0.45),
            (x + 0.028, 0, 0.45),
            0.059,
            (c.thermal, c.silver, c.thermal, c.rad)[j % 4],
            48,
            bevel=0.001,
        )
        v.torus('钛合金焊缝', (x, 0, 0.45), 0.0586, 0.0016, c.silver, 'X', n=48, m=6)
    v.rod('排气内衬', (-2.2148, 0, 0.45), (-2.212, 0, 0.45), 0.056, c.black, 48)


def build(v, emblem=None):
    c = SimpleNamespace(
        emblem=decal_material(v, emblem),
        dark=v.mat('松石深绿车漆', '05352F', 0.47, 0.255),
        ivory=v.mat('暖白转印', 'FAF9F2', 0.035, 0.328),
        gold=v.mat('稻穗金车漆', 'C5A56A', 0.68, 0.265),
        thermal=v.mat('退火钛', '705945', 0.66, 0.327),
        rad=v.mat('散热铝', '383E41', 0.67, 0.41),
        paint=v.mat('五山绿车漆', '007A49', 0.46, 0.218),
        white=v.mat('陶瓷白车漆', 'FFFAED', 0.12, 0.26),
        accent=v.mat('紫荆细线', 'A53E78', 0.15, 0.3),
        carbon=v.mat('底盘碳纤维', '22252C', 0.25, 0.37),
        rubber=v.mat('防滑包胶', '2E2E32', 0.03, 0.67),
        black=v.mat('消光黑', '090A0E', 0, 0.74),
        silver=v.mat('钛合金', '949DA7', 0.78, 0.29),
        skid=v.mat('耐磨树脂', '916B44', 0.06, 0.64),
        light=v.mat('换挡提示灯', '1AD896', 0.1, 0.23, emission=1.25),
        mirror=v.mat('蓝镜片', 'C0D5E2', 0.96, 0.09),
    )
    _chassis(v, c)
    _pods(v, c)
    _spine(v, c)
    formula_cockpit.build(v, c)
    formula_wheels.build(v)
    formula_wings.build(v)
