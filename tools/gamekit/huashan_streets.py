# SPDX-License-Identifier: MIT
"""Continuous Huashan carriageways. Local coordinates are east, north, up."""

import math
import struct
from functools import lru_cache
from itertools import pairwise
from typing import NamedTuple

import huashan_bank as bank
from huashan import corridor
from road_mesh import joins

# Camera-derived estimates between kerbs, not cadastral measurements.
SHORE_WIDTH = 7.4
MAIN_WIDTH = 10.4
YELLOW = "efb83e"
# Offset the centre inland. Widening symmetrically would put the outside
# wheels over water. Retain the two map junctions and the final approach.
SHORE = [
    (-1131.53, 399.75),
    (-1126.1, 396.7),
    (-1112.67, 385.30),
    (-1107.7, 380.88),
    (-1088.3, 359.88),
    (-1068, 342.08),
    (-1052.6, 327.42),
    (-1044.34, 313.92),
    (-1042.39, 302.26),
    (-1044.61, 292.32),
    (-1049.58, 287.75),
    (-1058.36, 281.23),
]
LEVEL = [
    -2.18,
    -1.91,
    -2.01,
    -2.34,
    -3.19,
    -2.38,
    -1.28,
    -0.58,
    -0.39,
    -0.47,
    -0.54,
    -0.68,
]
MAIN = [
    (-949.895, 292.915),
    (-969.425, 307.775),
    (-980.24, 319.93),
    (-989.405, 335.745),
    (-996.125, 355.16),
]


# Survey in game XZ, from dorm 11 towards the T junction at dorm 15.
# Paired stations let the two lanes use exactly the same crown at the turn.
OUTER = [
    (-993.13, -356.94),
    (-998.06, -378.6),
    (-999.84, -386.57),
    (-1000.01, -393),
    (-1000.33, -399.7),
    (-1001.1, -403.7),
    (-1002.94, -407.38),
    (-1005.91, -410.3),
    (-1010.2, -412.2),
    (-1016, -413.14),
    (-1022, -414.66),
    (-1032.12, -419.41),
    (-1081.73, -437.76),
]
INNER = [
    (-999.12, -353.38),
    (-1003.06, -377.48),
    (-1004.53, -385.37),
    (-1004.44, -393),
    (-1004.82, -399.18),
    (-1005.42, -402.18),
    (-1006.54, -404.73),
    (-1008.55, -406.67),
    (-1011.54, -407.87),
    (-1017, -408.76),
    (-1023.52, -410.41),
    (-1034, -414.4),
    (-1084.9, -433.25),
]


def projection(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    u, v = p[0] - a[0], p[1] - a[1]
    t = max(0, min(1, (u * dx + v * dy) / (dx * dx + dy * dy)))
    return math.hypot(u - t * dx, v - t * dy), t


def landing(ground, fit):
    # The old apron rose at 19% across the turning circle. Match the
    # crossfall of the through road and the sill at the stair bottom.
    keep = []
    for i, old, new in fit["grid"]:
        x, y = 2 * (i % 1601) - 1600, 1152 - 2 * (i // 1601)
        if not (-1138 <= x <= -1116 and 392 <= y <= 408) or (x > -1123 and y > 401):
            keep.append([i, old, new])
            continue
        w = min(1, (x + 1138) / 5, (-1116 - x) / 6, (y - 392) / 4, (408 - y) / 2)
        h = max(-2.84, min(-1.9, -2.18 - (y - 400) * 0.104))
        target = round(new + w * (100 * h - new))
        if old != ground.grid[i]:
            raise ValueError("西园湖畔路口场地高程冲突")
        saved = ground.bed[i][1] if i in ground.bed else old
        ground.grid[i] = target
        if saved == target:
            ground.bed.pop(i, None)
        else:
            ground.bed[i] = [i, saved, target]
    fit["grid"] = keep


def apron(s):
    # Continue the unmarked concrete across the swept area of the turn.
    for x in range(-1135, -1122):
        for y in range(396, 409):
            if x < -1132 and not 399 <= y <= 403:
                continue
            if x < -1130 and y < 399:
                continue
            q = [
                (u, v, s.ground(u, v) + 0.128)
                for u, v in [(x, y), (x + 1, y), (x + 1, y + 1), (x, y + 1)]
            ]
            s.mesh(q, [(0, 1, 2), (0, 2, 3)], "aba699")


def grade(g, change):
    # Regrade the old outer wheel tracks on the coarse grid. The entrance
    # at the canteen uses the original sitefit contact triangles.
    samples = {}
    for i, (a, b) in enumerate(pairwise(SHORE)):
        for x, y, t in corridor([a, b], 5.8, 2):
            if y >= 392 or i == 10 or (y >= 386 and x >= -1110):
                continue
            d, _ = projection((x, y), a, b)
            h = LEVEL[i] + t * (LEVEL[i + 1] - LEVEL[i])
            if (x, y) not in samples or d < samples[x, y][0]:
                samples[x, y] = d, h
    for (x, y), (d, h) in samples.items():
        change(x, y, h, min(1, (5.8 - d) / 1.45))
    for i in list(g.fine):
        x = i % 6401 * 0.5 - 1600
        y = 1152 - i // 6401 * 0.5
        if (
            -1126 < x < -1040
            and 290 < y < 392
            and any(projection((x, y), a, b)[0] < 3.75 for a, b in pairwise(SHORE))
        ):
            del g.fine[i]


def navigation(rows, centre, write):
    rows["852603772.0"][2] = SHORE_WIDTH
    # Keep junction graph vertices shared with the footways and both
    # directional routing lines. Paint the entire road between them.
    for line, r in [
        (SHORE, SHORE_WIDTH / 2 - 0.12),
        (MAIN, MAIN_WIDTH / 2 - 0.1),
        ([(x, -z) for x, z in centre], 4.63),
        ([(-1131.53, 399.75), (-1123, 405.89), (-1112, 406.53)], 3.1),
    ]:
        for x, y, _ in corridor(line, r):
            write(x, -y, 10)


def retire(name, chunks, indices):
    # Old asphalt, kerbs and markings cross section boundaries in three
    # different GLBs. Remove only faces inside the replacement surfaces.
    if name not in ("hscourts", "hslane", "hsyard"):
        return indices
    pts = [(x, -z) for x, h, z in struct.iter_unpack("<3f", chunks[0])]
    bins = {}
    for line, r in [(SHORE, 3.66), (MAIN, 5.68)]:
        for a, b in pairwise(line):
            for u in range(
                math.floor((min(a[0], b[0]) - r) / 8),
                math.floor((max(a[0], b[0]) + r) / 8) + 1,
            ):
                for v in range(
                    math.floor((min(a[1], b[1]) - r) / 8),
                    math.floor((max(a[1], b[1]) + r) / 8) + 1,
                ):
                    bins.setdefault((u, v), []).append((a, b, r, line))
    hidden = []
    for x, y in pts:
        hidden.append(
            (
                -1134.8 < x < -1122.45
                and 399.25 < y < 403.75
                or -1131.9 < x < -1122.45
                and 403.75 <= y < 407.5
            )
            or (-1040 < x < -1021.95 and 290 < y < 295.98)
            or any(
                projection((x, y), a, b)[0] < r
                and (line is SHORE or 293 < y < 355.1)
                and (line is MAIN or 283.5 < y < 398.7)
                for a, b, r, line in bins.get(
                    (math.floor(x / 8), math.floor(y / 8)), ()
                )
            )
        )
    return b"".join(
        indices[i * 6 : i * 6 + 6]
        for i, (a, b, c) in enumerate(struct.iter_unpack("<3H", indices))
        if not (hidden[a] and hidden[b] and hidden[c])
    )


def lamps(name, doc, chunks, s):
    # Reuse the original objects, including the bases, outside the new kerbs.
    shifts = {
        "hslane": (4, {8: (-1100.64, 366.97), 9: (-1078.03, 345.38)}),
        "hscourts": (
            4,
            {
                1: (-964.5, 311.7),
                2: (-983.5, 338.5),
                3: (-992.15, 366.8),
                4: (-1008.48, 392.71),
                5: (-1056.01, 323.78),
            },
        ),
        "hsyard": (
            3,
            {0: (-1023.95, 419.62), 1: (-1052.94, 430.67), 2: (-1118.45, 402.24)},
        ),
    }
    slot, targets = shifts[name]
    if doc["nodes"][slot]["name"] != name + "-lamp-0":
        raise ValueError("华山灯组有变")
    idx = slot * 4
    points = list(struct.iter_unpack("<3f", chunks[idx]))
    for j, (x, y) in targets.items():
        a, b = j * 360, (j + 1) * 360
        part = points[a:b]
        floor = min(t[1] for t in part)
        base = [p for p in part if p[1] < floor + 0.26]
        dx = x - sum(p[0] for p in base) / len(base)
        dz = -y - sum(p[2] for p in base) / len(base)
        dh = s.ground(x, y) - floor - 0.15
        points[a:b] = [(u + dx, h + dh, v + dz) for u, h, v in part]
    if name == "hslane":
        # Painted aluminium shafts at the shore. Keep the dark lens and foot.
        ink = bytearray(chunks[idx + 2])
        for j in targets:
            base_y = min(pt[1] for pt in points[j * 360 : (j + 1) * 360])
            for k in range(j * 360, (j + 1) * 360):
                if 0.7 < points[k][1] - base_y < 4.7:
                    ink[4 * k : 4 * k + 3] = bytes((164, 162, 151))
        chunks[idx + 2] = ink
    chunks[idx] = b"".join(struct.pack("<3f", *p) for p in points)
    doc["accessors"][idx].update(
        min=list(map(min, zip(*points))), max=list(map(max, zip(*points)))
    )


class RoadSection(NamedTuple):
    distance: float
    x: float
    y: float
    nx: float
    ny: float
    half: float

    def xy(self, offset):
        return self.x + offset * self.nx, self.y + offset * self.ny


WALK = 1.88  # kerb and three 570 mm paving courses
PARK_START = 25.4  # join the upper stair apron at the same kerb station
PARK_WIDTH = 2.60
MOSAIC_JOIN = 377.02


def parking_edge(s):
    """Back of the four paving courses, including the short mosaic return."""
    rows, knots = sections()
    for row in rows:
        if PARK_START <= row.distance <= knots[2]:
            x, y = row.xy(row.half + WALK + PARK_WIDTH)
            yield x, y, s.ground(x, y) + 0.206
    yield x, MOSAIC_JOIN, s.ground(x, MOSAIC_JOIN) + 0.12


@lru_cache(None)
def sections():
    """Survey stations shared by the asphalt, paint, verges and upper landing."""
    points = [
        MAIN[-2],
        *[((x + u) / 2, -(z + v) / 2) for (x, z), (u, v) in zip(OUTER, INNER)],
    ]
    width = (
        MAIN_WIDTH / 2,
        5.2,
        4.96,
        4.8,
        4.66,
        4.68,
        4.66,
        4.63,
        4.65,
        4.73,
        4.79,
        4.75,
        4.9,
        4.767,
    )
    assert len(points) == len(width)
    # Short tangent handles through the 90 degree bend. The long descent
    # joins the native junction at its original skewed end section.
    normals = joins(points, 1)
    inlet = joins(MAIN, MAIN_WIDTH)[-2]
    normals[0] = joins(MAIN[:-1], MAIN_WIDTH)[-1]
    skew = inlet[0] * normals[0][1] - inlet[1] * normals[0][0]
    rows, knots = [], [0.0]
    for i, (a, b) in enumerate(pairwise(points)):
        length = math.dist(a, b)
        n = math.ceil(length / (0.37 if 4 <= i <= 10 else 0.62))
        handles = [
            (ny * length / math.hypot(nx, ny), -nx * length / math.hypot(nx, ny))
            for nx, ny in normals[i : i + 2]
        ]
        for k in range(int(i > 0), n + 1):
            t = k / n
            ease = t * t * (3 - 2 * t)
            x, y = [
                u + (v - u) * ease + t * (1 - t) * ((1 - t) * du - t * dv)
                for u, v, du, dv in zip(a, b, *handles)
            ]
            dx, dy = [
                6 * t * (1 - t) * (v - u)
                + (1 - t) * (1 - 3 * t) * du
                + t * (3 * t - 2) * dv
                for u, v, du, dv in zip(a, b, *handles)
            ]
            nx, ny = -dy / math.hypot(dx, dy), dx / math.hypot(dx, dy)
            w = width[i] + (width[i + 1] - width[i]) * ease
            if i == 0:
                # Inherit the incoming tangent but retain the existing
                # oblique seam. Fade only the tangent component of its cut.
                drift = skew * (1 - ease)
                nx, ny = nx + drift * ny, ny - drift * nx
            if i == len(points) - 2:
                # Blend the small residual angle into the last few metres.
                r = max(0.0, 1 - (1 - t) * length / 9)
                nx += r * (-2.2977 / w - nx)
                ny += r * (-4.177125 / w - ny)
                x += r * (-1083.3165 - b[0])
                y += r * (435.505555 - b[1])
            d = (
                rows[-1].distance + math.hypot(x - rows[-1].x, y - rows[-1].y)
                if rows
                else 0
            )
            rows.append(RoadSection(d, x, y, nx, ny, w))
        knots.append(d)
    return rows, knots


def upper_grade(ground, writes):
    """Remove the old diagonal dip under the downhill lane and its walk."""
    rows, _ = sections()
    profile = [
        (49, 6.31),
        (74, 6.31),
        (80, 6.29),
        (85, 6.23),
        (94, 5.97),
        (103, 5.54),
        (110, 5.13),
    ]
    samples = {}
    # Keep the fine/coarse grid edits together. Blend outside the back
    # of either walk and beyond both ends of this part of the hillside.
    spine = [r for r in rows[::4] if 49 <= r.distance <= 110]
    for a, b in pairwise(spine):
        for j in range(
            math.floor(2 * min(a.x, b.x)) - 18, math.ceil(2 * max(a.x, b.x)) + 19
        ):
            for k in range(
                math.floor(2 * min(a.y, b.y)) - 18, math.ceil(2 * max(a.y, b.y)) + 19
            ):
                x, y = j * 0.5, k * 0.5
                gap, t = projection((x, y), (a.x, a.y), (b.x, b.y))
                if gap >= 9 or (x, y) in samples and gap >= samples[x, y][0]:
                    continue
                samples[x, y] = (gap, a.distance + t * (b.distance - a.distance))
    replaced = set()
    for (x, y), (gap, d) in samples.items():
        blend = min(
            1.0,
            (9 - gap) / 1.7,
            (d - spine[0].distance) / 5,
            (spine[-1].distance - d) / 4,
        )
        if blend <= 0:
            continue
        target = next(
            h + (k - h) * (d - a) / (b - a)
            for (a, h), (b, k) in pairwise(profile)
            if a <= d <= b
        )
        i = round((1152 - y) * 2) * 6401 + round((x + 1600) * 2)
        old = writes.get(i, (0, 0))[1]
        dh = (target - ground.height(x, -y)) * 100
        writes[i] = (1, round(old + (dh - old) * blend))
        if x % 2 == y % 2 == 0:
            replaced.add(int((1152 - y) / 2) * 1601 + int((x + 1600) / 2))
    return replaced


def upper_road(s):
    """One sweep from the stair landing to No. 15, including the crossing."""
    from huashan_finish import PAVERS

    rows, knots = sections()
    crossing, end = knots[3], knots[-1]

    def vertex(row, offset, h):
        x, y = row.xy(offset)
        return x, y, s.ground(x, y) + 0.116 + h

    def mix(a, b, fraction):
        return tuple(x + (y - x) * fraction for x, y in zip(a, b))

    def face(q, ink, floor=False):
        s.mesh(q, [(0, 1, 2), (0, 2, 3)], ink)
        if floor:
            s.paving.extend(((q[0], q[1], q[2]), (q[0], q[2], q[3])))

    def sweep(a, b):
        # Sweep paint with the road triangles. Clipping by travelled distance
        # keeps dash ends and crossing bars square even where the lanes taper.
        start, stop = a.distance, b.distance

        def strip(lo, hi, ink, lift=0.0, begin=0.0, finish=end, side=0, floor=False):
            if begin >= stop or finish <= start:
                return

            def at(row, d):
                offset = side * (row.half + d) if side else d
                return vertex(row, offset, lift)

            if side < 0:
                lo, hi = hi, lo
            p, q, r, t = at(a, lo), at(b, lo), at(b, hi), at(a, hi)
            u, v = (
                max(0.0, (begin - start) / (stop - start)),
                min(1.0, (finish - start) / (stop - start)),
            )
            if v - u > 1e-6:
                face(
                    [mix(p, q, u), mix(p, q, v), mix(t, r, v), mix(t, r, u)], ink, floor
                )

        # Coincident edge vertices make the yellow stripe independent of
        # lateral terrain changes. Both sides share the centre vertex.
        def lane(row):
            w = row.half
            ds = [
                0.0,
                0.065,
                w / 5,
                2 * w / 5,
                3 * w / 5,
                4 * w / 5,
                w - 0.29,
                w - 0.15,
                w,
            ]
            return [vertex(row, d, 0) for d in [-d for d in ds[:0:-1]] + ds]

        pa, pb = lane(a), lane(b)
        # The retired parking slab also cut through the old road contact
        # under this bend. Use the new asphalt from kerb to kerb here.
        over_cut = start < knots[12] and stop > knots[2]
        for j in range(len(pa) - 1):
            face([pa[j], pb[j], pb[j + 1], pa[j + 1]], "515456", over_cut)

        for side in (-1, 1):
            # In clip 5 the kerb marking opens briefly by the stone
            # bollards. The opposing side stays continuous around the bend.
            if side == 1:
                intervals = [
                    (0, crossing - 7.9),
                    (crossing - 7.15, crossing - 5.6),
                    (crossing - 4.85, crossing - 3.3),
                    (crossing + 1.77, end - 4),
                ]
            else:
                intervals = [(0, crossing - 1.77), (crossing + 1.77, end - 4)]
            for u, v in intervals:
                strip(-0.29, -0.15, YELLOW, 0.012, u, v, side)

            if start >= end - 4:
                continue

            def walk(row, d, h=0, *, side=side):
                drop = min(1.0, max(0.0, (abs(row.distance - crossing) - 1.5) / 1.35))
                lift = 0.006 + 0.084 * drop
                return vertex(row, side * (row.half + d), lift + h)

            def top(lo, hi, ink, h=0, support=False, *, walk=walk, side=side):
                q = [walk(a, lo, h), walk(b, lo, h), walk(b, hi, h), walk(a, hi, h)]
                face(q if side > 0 else q[::-1], ink, support)

            top(0, 0.17, "c9c1b4", 0.002, True)
            for d in (0, WALK):
                p, q = walk(a, d), walk(b, d)
                s.mesh(
                    [p, q, (*q[:2], q[2] - 0.34), (*p[:2], p[2] - 0.34)],
                    [(0, 1, 2, 3), (3, 2, 1, 0)],
                    "928b80",
                )
            for k in range(3):
                top(0.17 + k * 0.57, 0.17 + (k + 1) * 0.57, PAVERS, 0, True)

            if side == 1:
                # Continuous bicycle strip between the 11/12 landing and
                # the mosaic forecourt, outside the through walking lane.
                if PARK_START <= start < knots[2]:
                    # The stair landing owns the back wall and the guardrail.
                    # A second skirt here would cut through its tapered infill.
                    for k in range(4):
                        top(WALK + PARK_WIDTH * k / 4, WALK + PARK_WIDTH * (k + 1) / 4,
                            PAVERS, 0, True)
                # The front-wheel path and tree pits sit behind the ribs.
                top(0.85, 1.17, "c6b18b", 0.004)
                for j in range(5):
                    d = 0.868 + j * 0.063
                    top(d, d + 0.032, "e1c48d", 0.009)
                if int(start / 0.85) != int(stop / 0.85):
                    for left, right in ((0.17, 0.85), (1.17, WALK)):
                        s.beam(
                            walk(a, left, 0.002),
                            walk(a, right, 0.002),
                            0.009,
                            0.003,
                            "9d9589",
                        )

        for u, v in ((0, crossing - 1.85), (crossing + 1.85, end - 10.2)):
            strip(-0.065, 0.065, YELLOW, 0.012, u, v)
        for u, v in ((crossing - 1.34, crossing + 1.34), (end - 8.7, end - 6.1)):
            if start < v and stop > u:
                for j in range(-5, 6):
                    strip(0.78 * j - 0.20, 0.78 * j + 0.20, "e0dfcf", 0.024, u, v)
        strip(-4.2, -0.18, "f1d28c", 0.018, end - 10.2, end - 10)

    for a, b in pairwise(rows):
        sweep(a, b)

    # Tile the narrow return where the skewed parking strip reaches
    # the rectangular mosaic court. The short end follows its first joint.
    idx = next(i for i, r in enumerate(rows) if r.distance == knots[2])
    row = rows[idx]
    # The walk continues turning here. End the first tile on that exact
    # line instead of running its square corner underneath the next bay.
    a, b = [vertex(r, r.half + WALK, 0.09) for r in rows[idx:idx + 2]]
    joint = mix(a, b, (MOSAIC_JOIN - a[1]) / (b[1] - a[1]))
    for k in range(4):
        p, q = [vertex(row, row.half + WALK + PARK_WIDTH * j / 4, 0.09) for j in (k, k + 1)]
        tail = [(x, MOSAIC_JOIN, s.ground(x, MOSAIC_JOIN) + 0.12) for x, y, z in (q, p)]
        if k == 0:
            tail[1] = joint
        face([p, *tail[::-1], q], PAVERS, True)

    for distance in (34.0, 37.25):
        row = min(rows, key=lambda r: abs(r.distance - distance))
        x, y, z = vertex(row, row.half + 0.315, 0.09)
        s.cylinder((x, y, z + 0.184), 0.137, 0.388, "989897", 16)
        s.cylinder((x, y, z + 0.386), 0.129, 0.019, "b3b0a9", 16)
        s.barriers.append(((x, y, z + 0.19), (0.255, 0.255, 0.39), 0))


def surface(s, shore):
    line = SHORE if shore else MAIN
    half = (SHORE_WIDTH if shore else MAIN_WIDTH) / 2
    normals = joins(line, half * 2)
    for i, (a, b) in enumerate(pairwise(line)):
        if not shore and i == len(line) - 2:
            upper_road(s)
            return
        length = math.dist(a, b)

        entrance = not shore and i == 0 and hasattr(s, "parcel_edge")
        knots = (
            [
                bank.MOUTH[0] + k * (bank.MOUTH[1] - bank.MOUTH[0]) / 16
                for k in range(17)
            ]
            if entrance
            else []
        )

        def p(t, d, h=0, i=i, a=a, b=b, length=length, entrance=entrance, knots=knots):
            # Stop the raised footway where the new paved return starts.
            # The road itself still reaches the original join.
            drop = not entrance and not shore and i == 0 and d >= half and h != 0
            f = (t / length) * (1 - 3.0 / length if drop else 1)
            nx, ny = [u + (v - u) * f for u, v in zip(normals[i], normals[i + 1])]
            x = a[0] + f * (b[0] - a[0]) + d * nx
            y = a[1] + f * (b[1] - a[1]) + d * ny
            if shore:
                z = LEVEL[i] + f * (LEVEL[i + 1] - LEVEL[i]) + 0.102
                if y > 391:
                    # Carry the crossfall of the turning apron to both kerbs.
                    z += min(1, (y - 391) / 4) * (s.ground(x, y) + 0.121 - z)
            else:
                z = s.ground(x, y) + 0.116
                # Drop the end of the raised footway flush with the
                # No. 11 upper apron. Do not lower the road or its marks.
                if drop and h > 0:
                    r = min(1, max(0, (length - t) / 2.6))
                    h = -0.013 + (h + 0.013) * r * r * (3 - 2 * r)
                if entrance and d >= half and h > 0:
                    h *= min(1.0, max(0.0, (knots[0] - t) / 1.55))
            return x, y, z + h

        if entrance:
            rail, far = bank.tie_in(s, [p(t, half) for t in knots])

            def road(t, depth, p=p):
                return p(t, half + depth)

        # The surveyed street and its two pavements use the same stations.
        # Include the tangent of the dropped kerb on every adjoining ribbon.
        stitched = not shore and i <= 1 and hasattr(s, "junction")
        count = math.ceil(length / 0.86)
        samples = [length * k / count for k in range(count + 1)]
        if entrance:
            join = s.junction.approach.station(p, half + bank.VERGE)
            samples = sorted([*samples, join])
            samples = (
                [t for t in samples if t < knots[0]]
                + knots
                + [t for t in samples if t > knots[-1]]
            )

        def stations(start, end, spacing, samples=samples, stitched=stitched):
            if stitched:
                return (
                    [start]
                    + [t for t in samples if start + 1e-5 < t < end - 1e-5]
                    + [end]
                )
            count = math.ceil((end - start) / spacing)
            return [start + (end - start) * k / count for k in range(count + 1)]

        def contact(t, d, p=p, i=i, length=length):
            # Bevel the inside of the 17 cm kerb for wheel contact. The top
            # meets the pavement and the bottom meets the actual asphalt.
            # Only the ends fade into the still unraised adjoining terrain.
            lift = min(1.0, max(0.0, (abs(d) - half) / 0.17)) * 0.09
            x, y, z = p(t, d, lift)
            fade = 1 if i == 0 else bank.ease((length - t) / 3.0)
            base = s.ground(x, y)
            return x, y, base + fade * (z - base)

        def ribbon(
            lo,
            hi,
            color,
            h=0,
            start=0,
            end=length,
            p=p,
            stitched=stitched,
            stations=stations,
            contact=contact,
        ):
            if end - start < 0.001:
                return
            solid = stitched and h in (0, 0.09, 0.096)
            if solid:
                stops = stations(start, end, 0.86)
            else:
                count = math.ceil((end - start) / 0.86)
                stops = [start + (end - start) * k / count for k in range(count + 1)]
            for u, v in pairwise(stops):
                corners = ((u, lo), (v, lo), (v, hi), (u, hi))
                q = [p(t, d, h) for t, d in corners]
                s.mesh(q, [(0, 1, 2), (0, 2, 3)], color)
                if solid:
                    if lo >= 0:
                        s.junction.lane(q)
                    a0, b0, c0, d0 = [contact(t, d) for t, d in corners]
                    s.paving.extend(((a0, b0, c0), (a0, c0, d0)))

        for j in range(8):
            ribbon(
                half * (j / 4 - 1),
                half * ((j + 1) / 4 - 1),
                ("aba699" if j < 4 else "ada89c") if shore else "515456",
            )
        if not shore and i == 1 and hasattr(s, "junction"):
            bank.shoulders(s, rail, far, road)
        for side in (-1, 1):
            opening = (
                shore
                and (i == 0 or 4 <= i <= 10 and side == 1)
                or not shore
                and side == 1
                and i in (1, 2)
            )
            stop = knots[0] if entrance and side == 1 else length
            if not opening:
                # Stop the kerb at the tangent of the Xiyuan junction.
                start = 2.15 if shore and side == 1 and i == 1 else 0
                for u, v in pairwise(stations(start, stop, 0.85)):
                    for d, z1, z2 in [
                        (half, -0.14, 0.096),
                        (half + 0.17, -1.55 if shore else -0.36, 0.096),
                    ]:
                        q = [
                            p(u, side * d, z1),
                            p(v, side * d, z1),
                            p(v, side * d, z2),
                            p(u, side * d, z2),
                        ]
                        # The campus material already draws both sides. A
                        # second quad with reversed winding gives every
                        # point two depths and opposite lighting normals.
                        faces = [(0, 1, 2, 3), (3, 2, 1, 0)]
                        if stitched:
                            inward = side > 0 if d == half else side < 0
                            faces = [faces[0 if inward else 1]]
                        s.mesh(q, faces, "938d81")
                ribbon(
                    *sorted((side * half, side * (half + 0.17))),
                    "ccc3b3",
                    0.096,
                    start,
                    stop,
                )
            if not shore:
                u, v = sorted((side * (half - 0.29), side * (half - 0.15)))
                if opening:
                    for k in range(0, int(length), 3):
                        ribbon(u, v, YELLOW, 0.018, k, min(length, k + 1.55))
                else:
                    ribbon(u, v, YELLOW, 0.018, end=stop)
                if not opening:
                    # Let the last paving courses lead into the forecourt
                    # instead of running through the old parking slab.
                    apron = entrance and side == 1
                    start_walk = join if apron else 0
                    for k in range(3):
                        d = half + 0.17 + 0.57 * k
                        ribbon(
                            *sorted((side * d, side * (d + 0.57))),
                            "c5bbae" if k != 1 else "c0b6a8",
                            0.09,
                            start=start_walk,
                            end=stop,
                        )
                    if stitched:
                        # Graded turf from the back of the walk to raw
                        # terrain. Do not leave a second 21 cm vertical
                        # face hidden under grass or extend a flat slab.
                        outer = side * (half + 1.88)
                        toe = side * (half + bank.VERGE)
                        lo, hi = sorted((outer, toe))
                        if apron:
                            x, y, _ = p(join, toe)
                            curb = [(x, y, s.ground(x, y) + 0.021)]
                            curb.extend(
                                p(join, half + offset, 0.09)
                                for offset in [1.88, 1.31, 0.74]
                            )
                            curb.extend(
                                p(t, half + 0.17, 0.09)
                                for t in reversed(stations(0, join, 0.86))
                            )
                            for pts, ink in s.junction.approach.build(s, p, curb):
                                s.mesh(pts, [(0, 1, 2)], ink)
                        for u, v in pairwise(stations(start_walk, stop, 0.86)):
                            q, bed = [], []
                            for t, d in ((u, lo), (v, lo), (v, hi), (u, hi)):
                                if d == toe:
                                    x, y, _ = p(t, d)
                                    z = s.ground(x, y)
                                    q.append((x, y, z + 0.021))
                                    bed.append((x, y, z))
                                else:
                                    q.append(p(t, d, 0.09))
                                    bed.append(contact(t, d))
                            if side == 1:
                                s.junction.lane(q)
                            s.mesh(q, [(0, 1, 2), (0, 2, 3)], bank.TURF)
                            s.paving.extend(
                                [(bed[0], bed[1], bed[2]), (bed[0], bed[2], bed[3])]
                            )
            for k in range(3, int(stop) - 1, 14):
                u, v = sorted((side * (half - 0.45), side * (half - 0.04)))
                ribbon(u, v, "494842", 0.025, k, k + 0.68)
                for m in range(8):
                    ribbon(u, v, "807e75", 0.03, k + 0.078 * m, k + 0.078 * m + 0.035)
        if shore:
            ribbon(-0.009, 0.009, "898577", 0.006)
            for k in range(2, int(length), 5):
                ribbon(-half, half, "898579", 0.007, k, k + 0.019)
        else:
            ribbon(-0.065, 0.065, YELLOW, 0.012)


def sidewalk(s, bicycle):
    # Drain covers and parked bicycles along the descent to No. 15.
    a, b = (-1033.06, 416.905), (-1083.315, 435.505)
    n = math.dist(a, b)

    def p(t, d, h):
        x = a[0] + ((b[0] - a[0]) * t - (b[1] - a[1]) * d) / n
        y = a[1] + ((b[1] - a[1]) * t + (b[0] - a[0]) * d) / n
        return x, y, s.ground(x, y) + h

    for t in (5, 18, 30, 42):
        d = 4.47
        s.beam(p(t, d, 0.134), p(t + 0.67, d, 0.134), 0.438, 0.044, "444343")
        for k in range(8):
            s.beam(
                p(t + 0.08 * k, d - 0.214, 0.132),
                p(t + 0.08 * k, d + 0.214, 0.132),
                0.029,
                0.013,
                "84837d",
            )
    for k, t in enumerate((8.3, 10.6, 13.4)):
        x, y, h = p(t, 6.47, 0.142)
        bicycle(s, x, y, h, ("474d4b", "42474b", "63838f")[k], -0.24 - 0.13 * k)
    # The short stone bollards stand at the crossing, clear of the turn.
    for t in (42.3, 44.2):
        x, y, h = p(t, 5.35, 0.135)
        s.cylinder((x, y, h + 0.27), 0.162, 0.54, "938e81", 12)
        s.cylinder((x, y, h + 0.535), 0.158, 0.042, "b1ab9f", 12)
