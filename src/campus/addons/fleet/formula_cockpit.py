# SPDX-License-Identifier: MIT
"""Five Mountains 26 cockpit. No external typefaces, images or sponsor decals."""

from math import atan2, cos, sin, tau
from types import SimpleNamespace

from mathutils import Vector


def _strip(v, name, rings, mat, bevel=0, smooth=True):
    n = len(rings[0])
    verts = [p for ring in rings for p in ring]
    faces = []
    for i in range(0, len(verts) - n, n):
        for j in range(n):
            a, b = i + j, i + (j + 1) % n
            faces.append((a, b, b + n, a + n))
    faces += [tuple(reversed(range(n))), tuple(range(len(verts) - n, len(verts)))]
    obj = v.mesh(name, verts, faces, mat, bevel=bevel, smooth=smooth, segments=2)
    for p in obj.data.polygons[-2:]:
        p.use_smooth = False


def _halo(v, c, m):
    # The side elevation rises from the shoulders to the crown. The
    # plan-view ellipse defines the sweep independently of this profile.
    span = 0.291

    def height(x):
        # Horizontal tangents at both ends, with most of the rise beside
        # the driver. Apply the same profile to the stripes and flap.
        t = max(0.0, min(1.0, (x + 0.055) / 0.752))
        return 0.791 + 0.122 * t * t * (3 - 2 * t)

    arc_steps, count = 48, 40
    heel = [
        (-0.087, 0.003, 0.003, 0.003),
        (-0.084, 0.013, 0.011, 0.017),
        (-0.078, 0.021, 0.017, 0.031),
        (-0.067, 0.027, 0.021, 0.046),
        (-0.051, 0.03, 0.025, 0.055),
        (-0.018, 0.032, 0.027, 0.061),
        (0.028, 0.032, 0.027, 0.062),
        (0.057, 0.031, 0.027, 0.061),
        (0.074, 0.03, 0.027, 0.056),
        (0.085, 0.03, 0.027, 0.046),
        (0.101, 0.029, 0.027, 0.036),
        (0.122, 0.029, 0.027, 0.03),
        (0.15, 0.029, 0.027, 0.027),
        (0.207, 0.029, 0.027, 0.027),
        (0.262, 0.029, 0.027, 0.027),
    ]
    mid = len(heel) + arc_steps

    def surface(i, a):
        side = 1 if i <= mid else -1
        k = mid - abs(i - mid)
        if k < len(heel):
            x, radius, top, bottom = heel[k]
            return Vector(
                (x, side * (span + radius * cos(a)), height(x) + (top if sin(a) > 0 else bottom) * sin(a))
            )
        t = tau * (k - len(heel)) / (4 * arc_steps)
        u, w = sin(t), cos(t)
        # Widen towards the central spine, leaving a round inner aperture.
        normal = Vector((span * u, side * 0.38 * w, 0)).normalized()
        x = 0.296 + 0.38 * u + 0.021 * u**8
        p = Vector((x, side * span * w, height(x)))
        p.z += (0.027 + 0.006 * u**10) * sin(a)
        return p + (0.029 + 0.047 * u**8) * cos(a) * normal

    # Open a patch on the underside of the bow. Its boundary forms the
    # first ring of the central pylon, sharing vertices with both branches.
    lo, hi, back, front = mid - 14, mid + 14, 19, 38
    verts, faces = [], []
    indices = {}
    for i in range(2 * mid + 1):
        for j in range(count):
            if lo < i < hi and back < j < front:
                continue
            indices[i, j] = len(verts)
            verts.append(surface(i, tau * (j + 4) / count))
    for i in range(2 * mid):
        for j in range(count):
            if lo <= i < hi and back <= j < front:
                continue
            k = (j + 1) % count
            faces.append((indices[i, j], indices[i, k], indices[i + 1, k], indices[i + 1, j]))
    faces.extend([tuple(reversed(range(count))), tuple(range(len(verts) - count, len(verts)))])

    seam = (
        [(lo, j) for j in range(back, front)]
        + [(i, front) for i in range(lo, hi)]
        + [(hi, j) for j in range(front, back, -1)]
        + [(i, back) for i in range(hi, lo, -1)]
    )
    last = [indices[k] for k in seam]

    def extend(ring):
        nonlocal last
        new = list(range(len(verts), len(verts) + len(ring)))
        verts.extend(ring)
        for j in range(len(new)):
            faces.append((last[j - 1], last[j], new[j], new[j - 1]))
        last = new

    # Fillet from the underside to the blade. A narrow waist opens out
    # again at the front mounting plate. The rear edge clears the wheel.
    angles = [atan2(mid - i, (j - 28.5) * 1.47) for i, j in seam]

    def blade(x, z, length, width):
        return [Vector((x + length * cos(a), width * sin(a), z)) for a in angles]

    start = [verts[i] for i in last]
    end = blade(0.863, 0.779, 0.051, 0.013)
    for step in range(1, 17):
        t = step / 16
        b = 1 - t
        ring = []
        for p, q, a in zip(start, end, angles):
            tangent = Vector((0.056 - 0.018 * cos(a), -0.084 * sin(a), -0.044 * cos(a) ** 2))
            r = q + Vector((-0.043, 0.001 * sin(a), 0.055))
            ring.append(b**3 * p + 3 * t * b**2 * (p + tangent) + 3 * t**2 * b * r + t**3 * q)
        extend(ring)
    for spec in [
        (0.882, 0.754, 0.05, 0.012),
        (0.905, 0.724, 0.049, 0.012),
        (0.922, 0.7, 0.049, 0.013),
        (0.932, 0.684, 0.051, 0.015),
        (0.94, 0.672, 0.055, 0.021),
        (0.944, 0.666, 0.059, 0.031),
        (0.947, 0.658, 0.064, 0.043),
        (0.947, 0.644, 0.064, 0.043),
    ]:
        extend(blade(*spec))
    faces.append(tuple(last))
    # Relax the junction only. Keep both rising rails, mounting pads
    # and the top profile at their design coordinates.
    joined = {indices[k] for k in seam}
    neighbours = [set() for _ in verts]
    for face in faces:
        for j, a in enumerate(face):
            b = face[j - 1]
            neighbours[a].add(b)
            neighbours[b].add(a)
    for _ in range(4):
        joined.update(set().union(*(neighbours[j] for j in joined)))
    for _ in range(6):
        updated = verts.copy()
        for j in joined:
            near = neighbours[j]
            centre = sum((verts[k] for k in sorted(near)), Vector()) / len(near)
            updated[j] = verts[j].lerp(centre, 0.5)
        verts = updated
    skin = v.mat('Halo · 缎面碳纤维', '262A2D', 0.36, 0.29)
    v.mesh('Halo · 一体式碳纤维整流罩', verts, faces, skin, smooth=True)
    v.box('Halo · 中柱底板', (0.947, 0, 0.652), (0.14, 0.1, 0.019), m.weave, 0.009, (0, -0.08, 0))
    # The slim secondary profile sits clear of the load-bearing bow.
    foil = []
    for i in range(mid - 28, mid + 29):
        p = surface(i, tau / 4)
        p.z += 0.011
        chord = 0.024 - 0.015 * ((i - mid) / 28) ** 4
        foil.append(
            [p + Vector((chord * cos(tau * j / 16), 0, 0.003 * sin(tau * j / 16))) for j in range(16)]
        )
    _strip(v, 'Halo · 上沿翼片', foil, m.weave)
    for s in (-1, 1):
        for di in (7, 23):
            p = surface(mid + di * s, tau / 4)
            v.box('Halo · 翼片支脚', p + Vector((0, 0, 0.004)), (0.019, 0.004, 0.015), m.weave, 0.0015)
        # Carry the engine-cover pinstripes around the outside of the bow.
        for angle, radius, stop, mat in [(0.46, 0.0016, 17, c.gold), (0.25, 0.001, 22, c.ivory)]:
            trace = [surface(mid + s * d, angle) for d in range(stop, mid - 4)]
            v.tube('Halo · 车队饰线', trace, radius, mat, n=8)
        v.rod('Halo · 钛螺钉', (0.976, 0.037 * s, 0.659), (0.976, 0.037 * s, 0.666), 0.0058, c.silver, 12)
        v.rod('Halo · 内六角', (0.976, 0.037 * s, 0.665), (0.976, 0.037 * s, 0.667), 0.0028, c.black, 6)
        # Inboard padding returns to the painted shoulder rail.
        v.tube(
            '头枕侧缘压线',
            [
                (-0.112, 0.136 * s, 0.7),
                (-0.07, 0.135 * s, 0.708),
                (0.036, 0.143 * s, 0.701),
                (0.082, 0.149 * s, 0.678),
            ],
            0.003,
            m.suede,
        )


def _seat(v, c, m):
    v.box('脚舱底衬', (0.235, 0, 0.316), (0.839, 0.373, 0.055), c.black, 0.024)
    v.box('转向柱防尘罩', (0.642, 0, 0.48), (0.113, 0.28, 0.279), m.weave, 0.044, (0, -0.11, 0))
    v.box('仪表遮光檐', (0.632, 0, 0.607), (0.153, 0.291, 0.039), c.black, 0.018, (0, -0.09, 0))
    v.rod('轴套', (0.561, 0, 0.519), (0.652, 0, 0.489), 0.046, m.titanium, 24, bevel=0.007)
    v.box('后颈缓冲枕', (-0.114, 0, 0.687), (0.087, 0.287, 0.141), m.suede, 0.037, (0, -0.18, 0))
    v.box('头枕内垫', (-0.077, 0, 0.697), (0.026, 0.183, 0.101), m.pad, 0.012, (0, -0.18, 0))
    for s in (-1, 1):
        v.box('座舱侧枕', (-0.027, 0.179 * s, 0.658), (0.244, 0.083, 0.106), m.suede, 0.038, (0, 0.076, 0))
        v.box('防撞头托', (-0.046, 0.141 * s, 0.672), (0.184, 0.027, 0.067), m.pad, 0.013, (0, 0.084, 0))
        lining = []
        for x, y, z in [
            (-0.122, 0.119, 0.665),
            (-0.048, 0.122, 0.659),
            (0.079, 0.123, 0.655),
            (0.19, 0.131, 0.654),
            (0.277, 0.145, 0.642),
            (0.34, 0.154, 0.63),
            (0.5, 0.156, 0.621),
            (0.566, 0.139, 0.619),
            (0.65, 0.116, 0.621),
            (0.739, 0.071, 0.629),
        ]:
            lining.append(
                [
                    (x, (y + dy) * s, h)
                    for dy, h in [
                        (0.04, 0.321),
                        (0.008, 0.321),
                        (0, 0.361),
                        (0, z - 0.039),
                        (0.003, z - 0.021),
                        (0.014, z - 0.009),
                        (0.031, z),
                        (0.054, z - 0.003),
                        (0.068, z - 0.018),
                        (0.068, z - 0.042),
                    ]
                ]
            )
        _strip(v, '座舱侧壁碳纤内衬', lining, m.weave)
        for x, y, z in [(0.19, 0.131, 0.607), (0.336, 0.154, 0.595), (0.51, 0.153, 0.583)]:
            v.rod('舱壁沉头铆钉', (x, (y + 0.004) * s, z), (x, (y - 0.002) * s, z), 0.0043, m.titanium, 12)
        for i in range(3):
            v.rod(
                '侧壁风槽',
                (0.204 + i * 0.035, (0.133 + 0.0056 * i) * s, 0.526),
                (0.227 + i * 0.035, (0.137 + 0.0056 * i) * s, 0.563),
                0.005,
                c.black,
                10,
            )
    # Lift the shoulders and hip edges away from the lower tub.
    rows = [
        (-0.084, 0.633, 0.114, 0.022),
        (-0.066, 0.622, 0.128, 0.043),
        (-0.023, 0.565, 0.137, 0.05),
        (0.037, 0.488, 0.138, 0.06),
        (0.096, 0.418, 0.14, 0.061),
        (0.14, 0.378, 0.14, 0.062),
        (0.179, 0.361, 0.14, 0.058),
        (0.221, 0.359, 0.141, 0.057),
        (0.277, 0.373, 0.139, 0.055),
        (0.316, 0.394, 0.136, 0.043),
        (0.333, 0.404, 0.129, 0.035),
    ]
    rings = []
    for x, z, w, rise in rows:
        top = [(x, w * t / 8, z + rise * (t / 8) ** 4) for t in range(-8, 9)]
        rings.append(top + [(x, w, 0.314), (x, -w, 0.314)])
    _strip(v, '碳纤座椅壳', rings, c.carbon)
    for s in (-1, 1):
        v.tube(
            '侧翼泡棉', [(x, w * s * 0.9, z + rise * 0.68) for x, z, w, rise in rows], 0.016, m.suede, n=12
        )
        v.tube(
            '侧翼滚边', [(x, w * s * 0.82, z + rise * 0.65 + 0.012) for x, z, w, rise in rows], 0.002, m.seam
        )
        # Webbing is a flat folded ribbon, with separate edge threads.
        path = [
            (-0.091, 0.09, 0.645),
            (-0.067, 0.09, 0.644),
            (-0.027, 0.085, 0.591),
            (0.029, 0.078, 0.518),
            (0.083, 0.068, 0.454),
            (0.124, 0.058, 0.412),
            (0.16, 0.036, 0.393),
            (0.185, 0.018, 0.389),
        ]
        belt = []
        for x, y, z in path:
            belt.append(
                [
                    (x, (y + dy) * s, z + dz)
                    for dy, dz in [(-0.021, -0.003), (0.021, -0.003), (0.021, 0.003), (-0.021, 0.003)]
                ]
            )
        _strip(v, '六点式肩带织带', belt, m.strap, 0.001, False)
        for offset in (-0.018, 0.018):
            v.tube('金色织边', [(x, (y + offset) * s, z + 0.0032) for x, y, z in path], 0.0007, m.gold, n=6)
        v.box(
            '肩带调节扣',
            (0.046, 0.075 * s, 0.504),
            (0.054, 0.052, 0.009),
            m.titanium,
            0.003,
            (0, 0.88, 0),
            segments=2,
        )
        v.box('回折织带', (0.0495, 0.075 * s, 0.507), (0.034, 0.04, 0.006), m.strap, 0.002, (0, 0.88, 0))
        for k in (-1, 1):
            v.rod(
                '肩扣止滑横杆',
                (0.052 + k * 0.009, 0.055 * s, 0.511 - k * 0.011),
                (0.052 + k * 0.009, 0.095 * s, 0.511 - k * 0.011),
                0.0023,
                c.silver,
                10,
            )
        # The pull tab sits flat against the lower webbing.
        v.box('织带拉片', (0.083, 0.068 * s, 0.461), (0.045, 0.032, 0.005), m.strap, 0.002, (0, 0.88, 0))
        for k in (-1, 1):
            v.rod(
                '缝线',
                (0.074, (0.068 + k * 0.012) * s, 0.479),
                (0.099, (0.068 - k * 0.012) * s, 0.449),
                0.00055,
                m.seam,
                6,
            )
        v.box('腰带', (0.184, 0.087 * s, 0.392), (0.042, 0.137, 0.008), m.strap, 0.003, (0.21 * s, 0, 0))
        v.box('腰带插销', (0.184, 0.041 * s, 0.388), (0.031, 0.039, 0.008), c.silver, 0.003)
        v.box(
            '防潜带', (0.229, 0.022 * s, 0.382), (0.082, 0.027, 0.006), m.strap, 0.002, (0, 0.077, 0.14 * s)
        )
    for r, z, h, mat in [
        (0.032, 0.382, 0.012, c.silver),
        (0.027, 0.393, 0.009, m.titanium),
        (0.018, 0.4, 0.006, m.gold),
    ]:
        v.rod('快拆锁扣', (0.184, 0, z), (0.184, 0, z + h), r, mat, 24)
    v.box('解锁拨片', (0.175, 0, 0.409), (0.041, 0.014, 0.006), m.red, 0.002, (0, 0, -0.33))


# A small original 3x5 matrix alphabet. Each group is batched as one mesh.
_GLYPHS = {
    'I': '72227',
    'G': '74757',
    '0': '75557',
    '1': '26227',
    '2': '71747',
    '3': '71717',
    '4': '55711',
    '5': '74717',
    '6': '74757',
    '7': '71111',
    '8': '75757',
    '9': '75717',
    'N': '55775',
    'T': '72222',
    'L': '44447',
    'P': '75744',
    'A': '25755',
    'D': '65556',
    'R': '75655',
    'S': '74717',
    'E': '74647',
    'H': '55755',
    'B': '65656',
    'K': '55655',
    'M': '57755',
    'V': '55552',
    'W': '55775',
    'F': '74644',
    'Y': '55222',
    'C': '74447',
    '-': '00700',
    ' ': '00000',
}


def _wheel(v, c, m):
    # Local millimetres: right on the display is -Y, and positive depth faces
    # the driver. Build flat, then tilt the complete assembly onto its shaft.
    hub = Vector((0.45, 0, 0.556))
    pivot = v.group('方向盘 · 快拆总成', hub, kind='steering_wheel')
    pivot['旋转轴'] = '转盘局部 X，正角向驾驶员右侧'

    def at(u, z, d):
        return hub + Vector((-d, -u, z)) * 0.001

    def block(label, u, z, d, w, h, t, mat, r=0, angle=0):
        v.box(
            label,
            at(u, z, d),
            (0.001 * t, 0.001 * w, 0.001 * h),
            mat,
            0.001 * r,
            (-angle, 0, 0),
            pivot,
            segments=2,
        )

    def disc(label, u, z, d, r, t, mat, n=20):
        v.rod(label, at(u, z, d), at(u, z, d + t), 0.001 * r, mat, n, pivot)

    def outline(label, profile, d, t, mat, r):
        n = len(profile)
        points = [at(u, z, dep) for dep in (d, d + t) for u, z in profile]
        faces = [(j, (j + 1) % n, (j + 1) % n + n, j + n) for j in range(n)]
        faces += [tuple(range(n)), tuple(range(n, 2 * n))]
        v.mesh(label, points, faces, mat, pivot, r * 0.001, segments=2)

    def glyphs(text, u, z, d, pitch, mat):
        verts, faces = [], []
        start = u - (len(text) * 4 - 1) * pitch / 2
        for j, char in enumerate(text):
            for row, line in enumerate(_GLYPHS[char]):
                for i in range(3):
                    if not int(line) & (4 >> i):
                        continue
                    x, y = start + (4 * j + i) * pitch, z + (1.5 - row) * pitch
                    k = len(verts)
                    verts.extend(
                        at(x + dx * pitch, y + dy * pitch, depth)
                        for depth in (d - 0.22, d)
                        for dx, dy in ((0, 0), (0.94, 0), (0.94, 0.94), (0, 0.94))
                    )
                    faces.extend([(k, k + 1, k + 2, k + 3), (k + 4, k + 5, k + 6, k + 7)])
                    for j2 in range(4):
                        a, b = k + j2, k + (j2 + 1) % 4
                        faces.append((a, b, b + 4, a + 4))
        v.mesh('点阵 · ' + text, verts, faces, mat, pivot)

    # Open grip cut-outs, two rear clutch paddles and upper shift levers.
    half = [
        (0, 82),
        (66, 82),
        (89, 73),
        (107, 59),
        (105, 32),
        (96, 15),
        (98, -13),
        (111, -32),
        (107, -57),
        (86, -68),
        (58, -77),
        (0, -77),
    ]
    outline('方向盘碳纤维本体', half + [(-u, z) for u, z in half[-2:0:-1]], -14, 27, m.weave, 4)
    for s in (-1, 1):
        grip = [
            (84, 53),
            (101, 64),
            (118, 68),
            (131, 64),
            (138, 56),
            (141, 39),
            (138, 19),
            (137, 0),
            (139, -26),
            (137, -42),
            (129, -53),
            (116, -55),
            (91, -47),
        ]
        v.tube('翻毛皮握把', [at(s * u, z, 5) for u, z in grip], 0.013, m.suede, pivot, n=20)
        v.tube('方向盘手缝线', [at(s * (u - 7), z, 15.9) for u, z in grip[3:10]], 0.0008, m.seam, pivot, n=6)
        for j in range(3):
            block('握把防滑纹', s * 138, -22 + 12 * j, 17, 8, 2, 2, c.rubber, 0.75)
        for z, h, w in [(29, 51, 48), (-36, 31, 49)]:
            block('碳纤换挡拨片', s * 94, z, -36, w, h, 4, c.carbon, 1.7, -s * 0.17)
            block('拨片支点', s * 75, z, -23, 11, 15, 23, m.titanium, 2)
        block('拇指滚轮', s * 100, 21, 13, 11, 26, 12, c.black, 3, s * 0.17)
        for j in range(5):
            block('滚轮压花', s * (100 + (j - 2) * 0.74), 13 + 4 * j, 19, 8, 1.3, 1, m.titanium)
        for j, (u, z, mat) in enumerate(
            [
                (78, 50, m.red),
                (93, 42, c.light),
                (78, 29, m.gold),
                (78, 9, m.blue),
                (82, -11, c.white),
                (91, -30, m.red),
            ]
        ):
            disc('按钮防误触圈', u * s, z, 12, 7.7, 5, m.titanium)
            disc('按键帽', u * s, z, 17, 5.6, 2, mat)
            disc('按键面', u * s, z, 19, 4.4, 0.6, c.black)
            labels = ('P', 'R', 'D', 'B', 'M', 'L') if s < 0 else ('A', 'T', 'K', 'F', 'E', 'S')
            glyphs(labels[j], u * s, z, 19.8, 1, m.lcd)
        for u, z in [(54, 76), (66, -58), (96, 58)]:
            disc('埋头螺丝', u * s, z, 13, 2.5, 1, c.silver, 12)
            disc('内六角', u * s, z, 14, 1.3, 0.1, c.black, 6)
    block('显示器铝框', 0, 18, 14, 135, 86, 6, m.titanium, 2.5)
    block('液晶屏黑边', 0, 18, 17, 131, 82, 3, c.black, 1.4)
    block('防眩屏', 0, 18, 18.6, 124, 75, 1.2, m.screen, 0.5)
    for j in range(15):
        x = (j - 7) * 8.4
        disc('转速灯座', x, 69, 13, 3.8, 2, m.titanium, 12)
        disc('换挡指示', x, 69, 15, 2.65, 1, (c.light if j < 6 else m.amber if j < 11 else m.blue), 12)
    # Static garage telemetry. These values are deliberately illustrative.
    block('中间挡位框', 0, 17, 19.34, 33, 44, 0.25, m.strap)
    for x in (-9, 9):
        block('空挡指示竖段', x, 17, 19.6, 5, 32, 0.19, c.light)
    block('空挡指示斜段', 0, 17, 19.7, 4.7, 33, 0.19, c.light, angle=0.555)
    glyphs('GEAR', 0, 46, 19.6, 1.4, m.lcd)
    glyphs('LAP', -40, 45, 19.5, 1.6, c.light)
    glyphs('01', -40, 20, 19.5, 4.1, m.lcd)
    glyphs('KPH', 40, 45, 19.5, 1.6, c.light)
    glyphs('000', 40, 20, 19.5, 3.35, m.lcd)
    glyphs('PIT', -41, -10, 19.5, 1.8, m.amber)
    glyphs('ERS 95', 36, -10, 19.5, 1.6, m.lcd)
    for i in range(3):
        u, z = (i - 1) * 41, -48
        disc('选择器外圈', u, z, 12, 16, 3, (c.light, m.gold, m.blue)[i], 32)
        disc('选择器表盘', u, z, 15, 14.8, 3, c.black, 32)
        for j in range(12):
            a = j * tau / 12
            block('标尺', u + 12.6 * sin(a), z + 12.6 * cos(a), 18.1, 1, 2.5, 0.2, m.lcd, angle=-a)
        disc('旋钮', u, z, 18, 10.4, 7, m.titanium, 24)
        for j in range(24):
            a = j * tau / 24
            block('防滑齿', u + 10.25 * sin(a), z + 10.25 * cos(a), 21.5, 1.2, 1, 6, m.titanium, angle=-a)
        block('旋钮拨杆', u, z, 26, 7, 19, 7, c.rubber, 1.5, 0.42 * (i - 1))
        block('旋钮位置', u - 2.8 * (i - 1), z + 6.5, 29.6, 3, 3, 0.6, m.gold)
        glyphs(('BB', 'MAP', 'ERS')[i], u, -69, 13.5, 1.55, m.lcd)
    for r, a, b, mat in [
        (36, -35, -12, m.titanium),
        (29, -49, -34, m.gold),
        (25, -67, -48, c.black),
        (17, -234, -66, c.silver),
    ]:
        disc('方向盘快拆轴', 0, 0, a, r, b - a, mat, 24)
    pivot.rotation_euler.y = 0.32


def build(v, c):
    m = SimpleNamespace(
        weave=v.mat('座舱细纹碳纤维', '191E22', 0.27, 0.32),
        titanium=v.mat('烟灰钛金属', '4D5559', 0.81, 0.28),
        gold=v.mat('香槟金阳极氧化', 'BB9657', 0.68, 0.29),
        seam=v.mat('枕垫滚边', '545C5A', roughness=0.58),
        suede=v.mat('座椅翻毛皮革', '262B2C', roughness=0.77),
        pad=v.mat('吸能泡棉', '33393A', roughness=0.71),
        strap=v.mat('墨绿织带', '076046', roughness=0.64),
        screen=v.mat('防眩液晶', '07171C', roughness=0.32),
        lcd=v.mat('背光点阵', 'DDFFF5', roughness=0.33, emission=0.84),
        amber=v.mat('琥珀指示灯', 'FFAF3A', roughness=0.32, emission=0.72),
        red=v.mat('朱红按钮', 'CF412C', roughness=0.42),
        blue=v.mat('蓝色指示灯', '48AFFF', roughness=0.31, emission=0.56),
    )
    _halo(v, c, m)
    _seat(v, c, m)
    _wheel(v, c, m)
