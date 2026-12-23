# SPDX-License-Identifier: MIT
"""West Garden, from the lake steps to the fork. Coordinates east/north/up."""

import math
import struct
from itertools import pairwise
from random import Random

from huashan_pages import _axis, _contact_triangle, _page
from huashan_scene import tint
from road_preview import _read

# Station, running level and unit vector towards the planted side. Keep
# the existing lower joint and the upper tee. Stations 8..10 frame the
# opening opposite V11's diagonal stair, perpendicular to its centreline.
LANE = [
    (-1123, 405.89, -2.805, -0.584, 0.812),
    (-1120, 406.40, -2.893, -0.065, 0.998),
    (-1116, 406.42, -2.916, 0, 1),
    (-1112.05, 406.53, -2.916, -0.062, 0.998),
    (-1108.11, 407.02, -2.832, -0.292, 0.956),
    (-1104.32, 408.74, -2.493, -0.506, 0.863),
    (-1099.35, 412.05, -1.728, -0.572, 0.82),
    (-1094.31, 415.61, -0.864, -0.585, 0.811),
    (-1090.02, 418.716, -0.081, -0.5863, 0.8101),
    (-1089.129, 419.361, 0.026, -0.5863, 0.8101),
    (-1088.238, 420.006, 0.133, -0.5863, 0.8101),
    (-1086.506, 421.995, 0.687, -0.887, 0.462),
    (-1085.49, 424.89, 1.39, -0.985, 0.172),
    (-1085.03, 428.24, 2.033, -0.998, 0.059),
    (-1084.9, 430.96, 2.255, -1, 0),
    (-1084.9, 433.25, 2.327, -1, 0),
]
FLAT = 2.124
CREST = (-1092.554, 426.744)
TOE = (-1090.799, 421.698)
RUN, HALF, COUNT = 0.34, 0.86, 12


def along(a, b, t):
    return tuple(x + t * (y - x) for x, y in zip(a, b))


def wing(i):
    # landscape.js hillside.point, in the original gate frame, using
    # the 36 stations and cubic easing of the authored left wing.
    if i == -1:
        return -1105.68, 422.292, FLAT
    t = i / 36
    x = 6.5 + 8.57 * t
    v = -8.1399615 * (1 - t * t * (3 - 2 * t))
    return (
        -1108.61965 + 0.95515 * x + 0.29616 * v,
        431.727 + 0.95515 * v - 0.29616 * x,
        FLAT,
    )


def stair(s, d, h):
    return TOE[0] - 0.5863 * s + 0.8101 * d, TOE[1] + 0.8101 * s + 0.5863 * d, h


def section(row, d, lift=0):
    x, y, h, u, v = row
    return x + d * u, y + d * v, h + lift


def profile(x, y):
    distance = math.inf
    level = 0
    side = 0
    for a, b in pairwise(LANE):
        dx, dy = b[0] - a[0], b[1] - a[1]
        t = max(0, min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)))
        u, v = x - a[0] - t * dx, y - a[1] - t * dy
        dist = u * u + v * v
        if dist < distance:
            distance = dist
            level = a[2] + (b[2] - a[2]) * t
            side = 1 if v * dx >= u * dy else -1
    return side * math.sqrt(distance), level


def inside(x, y):
    return -1123 < x < -1079 and 401 < y < 433 and abs(profile(x, y)[0]) < 7.4


def elevation(x, y):
    d, h = profile(x, y)
    # Fade to the dormitory slope on the outside only. Keep the lake
    # bank under the visible soil, including under the small landing.
    w = min(1, (x + 1123) / 3, (433 - y) / 2, (7.4 - abs(d)) / 4.15)
    if d > 3.25:
        w = min(w, (7.4 - d) / 2.4)
    return h, max(0, w)


def grade(change):
    for j in range(-2245, -2158):
        for k in range(803, 866):
            x, y = 0.5 * j, 0.5 * k
            if inside(x, y):
                h, w = elevation(x, y)
                change(x, y, h, w)


def verge(x, y):
    return -1114 < x < -1074 and 394 < y < 420 and profile(x, y)[0] <= 0


def lower_verge(g, writes):
    """Blend the No. 13 corridor into the lane outside the Xiyuan steps.

    Previously the narrow road and the new low courtyard both faded to
    the uphill survey in this strip. This left a ridge between them.
    """
    for ix in range(-2228, -2147):
        x = ix * 0.5
        for iy in range(788, 841):
            y = iy * 0.5
            d, lane = profile(x, y)
            if d > 0:
                continue
            influence = min(
                1, (x + 1114) / 4, (-1074 - x) / 10, (420 - y) / 5, (y - 394) / 5
            )
            if influence <= 0:
                continue
            # The road itself stays level across its section. The grade
            # on the south side meets the dorm plinth below its tile lip.
            start = -1.73 - 0.96 * max(0, min(1, (-1099 - x) / 8))
            t = max(0, y - 402.4)
            w = t / (t + max(0.01, -d - 3.4))
            level = start + (lane - start) * w if d < -3.4 else lane
            if d >= -3.4:
                influence = 1
            i = (2304 - iy) * 6401 + ix + 3200
            before = g.height(x, -y)
            current = before + writes.get(i, (0, 0))[1] * 0.01
            h = current + (level - current) * influence
            if ix % 4 or iy % 4:
                if d < -4 and influence > 0.99:
                    g.fine.pop(i, None)
                    writes.pop(i, None)
                    continue
                if d < -5 and i not in writes and i not in g.fine:
                    continue
            writes[i] = (1, round((h - before) * 100))

    # At the toe of the Xiyuan steps, the old fine strip began at north
    # 401.5 m. Its 36 cm ridge trapped the rear axle even on the new slab.
    # Use just the continuous two-metre roadbed across the turning apron.
    for ix in range(-2240, -2217):
        for iy in range(799, 808):
            if ix % 4 or iy % 4:
                i = (2304 - iy) * 6401 + ix + 3200
                g.fine.pop(i, None)
                writes.pop(i, None)

def land_contacts(site, fit):
    # Clipped cells next to the lower terrace use contact triangles
    # in lieu of the height grid. Keep the original terrace contacts.
    atlas = site.world["atlas"]
    meta, data = _read(site, atlas["contact"])
    pages = meta["pages"]
    at = len(data) - 18 * sum(row[3] for row in pages)
    records = {r["page"]: r for r in fit["contact"]}
    for row in pages:
        tx, tz, name, count, x0, z0, x1, z1 = row
        start = at
        at += 18 * count
        if name != "land" or x0 > -1079 or x1 < -1123 or z0 > -401 or z1 < -433:
            continue
        key = f"surface.land.{tx}.{tz}"
        r = records.get(key, {"page": key, "faces": count})
        changes = {j: (a, b) for j, a, b in r.get("move", [])}
        for i in range(count):
            for j, (x, h, z) in enumerate(_contact_triangle(data, start, row, i)):
                if not inside(x, -z):
                    continue
                off = 9 * i + 3 * j + 1
                initial, old = changes.get(off, (round(100 * h), round(100 * h)))
                level, w = elevation(x, -z)
                target = round(old + w * (100 * level - old))
                if target != initial:
                    changes[off] = initial, target
                else:
                    changes.pop(off, None)
        if changes:
            r["move"] = [[i, *changes[i]] for i in sorted(changes)]
            if key not in records:
                fit["contact"].append(r)


def patch(mesh, rows, colour, scene=None):
    """Shared positions along the run. Use the same triangles for walking."""
    previous = None
    for row in rows:
        ids = []
        for j, p in enumerate(row):
            ids.append(len(mesh.points))
            mesh.points.append((p[0], p[2], -p[1]))
            mesh.colors.extend(colour(p) if callable(colour) else colour)
            if previous is None or not j:
                continue
            for i, k, l in (
                (previous[j - 1], previous[j], ids[j - 1]),
                (ids[j - 1], previous[j], ids[j]),
            ):
                a, b, c = (mesh.points[m] for m in (i, k, l))
                area = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
                if abs(area) < 1e-8:
                    continue
                if area < 0:
                    k, l = l, k
                    b, c = c, b
                mesh.indices.extend((i, k, l))
                if scene is not None and area != 0:
                    u, v, w = [
                        (round(x * 100), round(-z * 100)) for x, _, z in (a, b, c)
                    ]
                    if (v[0] - u[0]) * (w[1] - u[1]) <= (w[0] - u[0]) * (v[1] - u[1]):
                        continue
                    scene.steps.append(tuple((x, -z, h) for x, h, z in (a, b, c)))
        previous = ids


def road(mesh, scene, lawn):
    # The pavement and the line stop at each entrance. Keep the kerb
    # opening and the paved walk exactly coincident at the bottom tread.
    def strip(lo, hi, d, e, lift, colour):
        rows = [[section(p, d, lift), section(p, e, lift)] for p in LANE[lo : hi + 1]]
        patch(mesh, rows, colour)

    # Use the graded roadbed for vehicles, route probes and walking.
    # A second elevated tread at the tee would block visits on the lane.
    def inner(row, d, lift):
        x, y, h = section(row, d, lift)
        # At the fork the lake road is already rising along the inside
        # corner. Share this edge with the pavement instead of cutting it.
        return x, y, max(h, scene.ground(x, y) + lift) if x < -1118 else h

    patch(mesh, [
        [inner(row, -3.27, 0.117), section(row, 3.18, 0.117)]
        for row in LANE[:6]
    ], (104, 98, 86, 255))
    # Taper the inside shoulder over a whole bay. A width jump at station
    # five used to leave a triangular notch through to the old turf.
    shoulder = section(LANE[5], -3.27, 0.117), section(LANE[6], -2.125, 0.061)
    patch(mesh, [
        [shoulder[0], section(LANE[5], 2.125, 0.117)],
        [shoulder[1], section(LANE[6], 2.125, 0.061)],
    ], (104, 98, 86, 255))
    strip(6, 15, -2.125, 2.125, 0.061, (104, 98, 86, 255))
    for sign in (-1, 1):
        for first, last in [(5, 8), (10, 14)] if sign > 0 else [(6, 13)]:
            strip(first, last, sign * 1.946, sign * 2.125, 0.102, (106, 98, 82, 255))

    for j in range(-2, 3):
        strip(13, 14, 0.69 * j - 0.183, 0.69 * j + 0.183, 0.087, (187, 186, 162, 255))
    # Follow the low wing all the way to its sill. Start the verge at
    # the real pavement edge, including the wider approach to the steps.
    rim = []
    for index, (a, b) in enumerate(pairwise(LANE[:-1])):
        count = max(1, math.ceil(math.dist(a[:2], b[:2]) / 0.52))
        for k in range(count + 1):
            if not k and rim:
                continue
            row = along(a, b, k / count)
            blend = max(0, min(1, index + k / count - 5))
            width = 3.27 - 1.145 * blend
            lift = 0.117 - 0.056 * blend
            near = along(*shoulder, blend) if index == 5 else section(row, -width, lift)
            if index < 2:
                near = along(inner(a, -width, lift), inner(b, -width, lift), k / count)
            x, y, h = inner(row, -width - 0.52, lift)
            q = [near, (x, y, h)]
            end = 8.24
            if index < 10:
                end = max(width + 0.68, min(15, (row[1] - 402.31) / max(row[4], 0.25)))
                if index < 4:
                    end = (
                        width
                        + 0.68
                        + (end - width - 0.68) * max(0, index + k / count - 3)
                    )
                elif index >= 7:
                    end = 8.24 + (end - 8.24) * max(0, (9 - index - k / count) / 2)
            for j in range(1, 17):
                u, v, _ = section(
                    row, -width - 0.52 - (end - width - 0.52) * j / 16, 0.09
                )
                z = scene.ground(u, v) + 0.065
                q.append((u, v, z + (h - z) * max(0, 1 - j / 3)))
            rim.append(q)
    patch(mesh, [r[:2] for r in rim], (145, 127, 105, 255))
    # These triangles use the repeatable lawn material in the arcade mesh.
    # Keep the same diagonal across the shared road edge and the grass.
    for prev, row in pairwise(rim):
        for j in range(1, len(row) - 1):
            lawn.mesh(
                [prev[j], prev[j + 1], row[j], row[j + 1]],
                [(0, 1, 2), (2, 1, 3)],
                "729346",
            )


def grass(p):
    x, y, _ = p
    n = math.sin(1.37 * x + 1.7 * y) + math.cos(2.21 * x - 0.77 * y)
    return tint("67783c" if n > 1 else "566b32" if n > -0.8 else "4c5e30")


def bank(scene, mesh, tip):
    # Pair points on the actual stair cheek and the V11 rim with
    # corresponding road sections. The inner edge wraps both landings.
    steps = [
        (-1123.38, 408.89, -2.873),
        (-1120, 408.98, -2.873),
        (-1116, 409.079, -2.873),
        (-1112.16, 409.265, -2.873),
        (-1112.41, 411.58, -1.97),
        (-1112.50, 413.53, -1.21),
        (-1112.50, 415.13, -1.21),
        (-1112.24, 418.60, 0.454),
        (-1112.10, 420.11, 0.454),
        (-1111.39, 424.035, 2.074),
        (*wing(0)[:2], 2.016),
    ]

    def edge(i):
        a = int(i)
        return section(along(LANE[a], LANE[min(15, a + 1)], i - a), 2.125, 0.095)

    def bed(pairs):
        rows = []
        for (a, b), (c, d) in pairwise(pairs):
            n = max(1, math.ceil(max(math.dist(a, c), math.dist(b, d)) / 0.65))
            for i in range(n):
                left, right = along(a, c, i / n), along(b, d, i / n)
                rows.append([along(left, right, j / 14) for j in range(15)])
        rows.append([along(c, d, j / 14) for j in range(15)])
        patch(mesh, rows, grass, scene)
        # Low understory, clear of the limestone coping and both stairs.
        scatter = Random(1245)
        for i, row in enumerate(rows):
            if math.dist(row[0], row[-1]) < 2.6:
                continue
            for j in range(4):
                t = scatter.uniform(0.095, 0.905)
                x, y, h = along(row[0], row[-1], t)
                if i:
                    r = rows[i - 1]
                    x, y, h = along((x, y, h), along(r[0], r[-1], t), scatter.random())
                yaw = scatter.random() * math.tau
                spread = scatter.uniform(0.82, 1.32)
                for k in range(4):
                    a = yaw + 1.57 * k
                    size = spread * scatter.uniform(0.57, 1.10)
                    u, v = size * math.cos(a), size * math.sin(a)
                    scene.mesh(
                        [
                            (x, y, h - 0.063),
                            (
                                x + 0.14 * u - 0.08 * v,
                                y + 0.14 * v + 0.08 * u,
                                h + 0.198 * size,
                            ),
                            (
                                x + 0.32 * u,
                                y + 0.32 * v,
                                h + 0.257 * size + 0.055 * math.cos(j + i),
                            ),
                            (
                                x + 0.14 * u + 0.08 * v,
                                y + 0.14 * v - 0.08 * u,
                                h + 0.198 * size,
                            ),
                        ],
                        [(0, 3, 2, 1)],
                        ("486529", "607e32", "778f42", "527033")[(i + j + k) % 4],
                    )

    # Lower terrace paving, between the original models' real toe and
    # the continuous dropped kerb along the lake.
    patch(mesh, [[p, edge(i)] for i, p in enumerate(steps[:4])], tint("c5bca9"), scene)
    pairs = [
        (p, edge(t))
        for p, t in zip(steps[3:], (3, 3.8, 4.25, 4.6, 5.1, 5.4, 5.85, 6.75))
    ]
    for i in range(2, 37, 2):
        pairs.append(((*wing(i)[:2], 2.019), edge(6.75 + (i / 36) * 1.25)))

    # End of bank follows the downhill side of the short stair.
    def foot(sign):
        return stair(0, sign * HALF, 0.087)

    def head(sign):
        return stair(RUN * COUNT, sign * HALF, FLAT)

    def lip(sign):
        return (-1094.558, 427.366, FLAT) if sign < 0 else (*CREST, FLAT)

    bed(pairs)

    def quad(a, b, c, d, color, solid=True):
        patch(mesh, [[a, b], [d, c]], tint(color), scene if solid else None)

    # Return pieces beside the stair. The lower bank runs right to the
    # cheek, without a triangle suspended from the old platform cut.
    a, b = pairs[-1]
    quad(a, b, foot(-1), head(-1), "677942")
    quad(a, head(-1), lip(-1), (*wing(35)[:2], 2.01), "687a40", False)
    # A separate raised landing and twelve 34 x 17 cm risers. Cap and
    # tread heights are shared with collision, including each nosing.
    quad(lip(-1), lip(1), head(1), head(-1), "adab99")
    for side in (-1, 1):
        # Close the returns all the way down to the planted grade.
        a, b = head(side), lip(side)
        scene.mesh(
            [a, b, (*b[:2], 0.92), (*a[:2], 0.92)],
            [(0, 1, 2, 3), (3, 2, 1, 0)],
            "958f80",
        )
        q = section(LANE[9 + side], 2.125, 0.061)
        quad(
            section(LANE[9], 2.125, 0.061), q, foot(side), stair(0, 0, 0.087), "98968a"
        )
    for i in range(COUNT):
        h = 0.087 + (i + 1) * 0.17
        s = RUN * (i + 0.5)
        x, y, _ = stair(s, 0, h)
        angle = math.atan2(0.8101, -0.5863)
        scene.box(
            (x, y, (h - 0.033 - 0.25) / 2),
            (RUN, 2 * HALF, h + 0.25 - 0.033),
            "777367",
            angle,
        )
        scene.box(
            (x, y, h - 0.0165), (RUN + 0.008, 2 * HALF + 0.012, 0.033), "a39f90", angle
        )
        scene.step(
            stair(i * RUN, -HALF, h),
            stair(i * RUN, HALF, h),
            stair((i + 1) * RUN, HALF, h),
            stair((i + 1) * RUN, -HALF, h),
        )
    # Continuous fascia in front of the clipped original foundations.
    for i in range(-1, 36):
        p, q = [(x + 0.012, y - 0.041, 2.135) for (x, y, h) in (wing(i), wing(i + 1))]
        scene.mesh([p, (*p[:2], 1.73), (*q[:2], 1.73), q], [(0, 1, 2, 3)], "b0aba0")
        quad(
            (*p[:2], 2.135),
            (*q[:2], 2.135),
            (q[0] + 0.045, q[1] + 0.14, 2.135),
            (p[0] + 0.045, p[1] + 0.14, 2.135),
            "b0aba0",
            False,
        )

    # Bank uphill of the stair; return to a paved crossing at the crest.
    def join(t):
        return along(lip(1), tip, t)

    bed(
        [
            (foot(1), edge(10)),
            (head(1), edge(11)),
            (lip(1), edge(12)),
            (join(0.56), edge(13)),
        ]
    )
    quad(join(0.56), edge(13), edge(14), join(0.86), "c8bfae")
    quad(join(0.86), edge(14), edge(15), tip, "c8bfae")


def build(site, fit, platform, scene, mesh, lawn):
    retire_link(site, fit)
    land_contacts(site, fit)
    road(mesh, scene, lawn)
    bank(scene, mesh, platform.vertex(platform.tip, 1))


def datum(ground, fit):
    # Start at the fitted lakeside grade, including the original lower
    # landing. Apply it once, before refining the new road to half metres.
    for i, old, new in fit["grid"]:
        x, y = 2 * (i % 1601) - 1600, 1152 - 2 * (i // 1601)
        if inside(x, y):
            if ground.grid[i] != old:
                raise ValueError("西园原坡脚标高已变化")
            saved = ground.bed[i][1] if i in ground.bed else old
            ground.grid[i] = new
            if saved != new:
                ground.bed[i] = [i, saved, new]
            else:
                ground.bed.pop(i, None)


def retire_link(site, fit):
    # Both the WSP land bake and the later Huashan GLB include this
    # segment. Retire only the asphalt and pavement on this alignment;
    # keep original indices intact for the remaining site-fit edits.
    groups = {
        "181bf4c80ada1e4e": (10, 15, 18),
        "dc6b79a77f550a83": (42, 44, 53, 55),
        "935ae8debb20fb43": (18, 23),
        "dfff048d3d0f1d71": (1,),
    }
    blocks = {(r["page"], r["chunk"]): r for r in fit["display"]}
    for row in site.world["atlas"]["pages"]:
        p = row[11]
        if p not in groups:
            continue
        chunks, data = _page(site, row)
        offset = first = 0
        for j, (n, x, h, z, step, tex) in enumerate(chunks):
            start = offset
            ink = start + 18 * n
            offset = ink + (4 if tex < 2 else 9) * n
            fragment = first
            first += n
            if j not in groups[p] or tex >= 2:
                continue
            r = blocks.get((p, j))
            if r is None:
                r = {"page": p, "chunk": j, "fragment": fragment, "faces": n}
                fit["display"].append(r)
            hidden = {i for a, count in r.get("omit", []) for i in range(a, a + count)}
            for i in range(n):
                # Thin WSP path below the dormitory sill, left suspended
                # above the new verge. Keep the porch and its slab intact.
                if data[ink + i : ink + 4 * n : n] == bytes.fromhex("aeaa9900"):
                    xs = _axis(data, start, n, i, x, step, 0)
                    zs = _axis(data, start, n, i, z, step, 2)
                    if (
                        min(xs) > -1108.2
                        and max(xs) < -1093.5
                        and min(zs) < -402.31
                        and min(zs) > -405.2
                    ):
                        hidden.add(i)
                    continue
                if data[ink + i : ink + 4 * n : n] not in (
                    bytes.fromhex("797b7705"),
                    bytes.fromhex("b5ad9900"),
                ):
                    continue
                u = sum(_axis(data, start, n, i, x, step, 0)) / 3
                v = -sum(_axis(data, start, n, i, z, step, 2)) / 3
                if (
                    -1112.65 < u < -1082.8
                    and 409 < v < 432.3
                    and abs(v - 414.55 - 0.7181 * (u + 1111)) < 4.5
                ):
                    hidden.add(i)
            if hidden:
                runs = []
                for i in sorted(hidden):
                    if runs and sum(runs[-1]) == i:
                        runs[-1][1] += 1
                    else:
                        runs.append([i, 1])
                r["omit"] = runs


def lamps(doc, chunks):
    # Move the two original poles with the new kerbs.
    if doc["nodes"][3]["name"] != "hsyard-lamp-0" or len(chunks[12]) != 6 * 360 * 12:
        raise ValueError("西园路灯组已变化")
    vals = bytearray(chunks[12])
    for i, (x, h, z) in enumerate(struct.iter_unpack("<3f", chunks[12])):
        if 720 <= i < 1080:
            x, h, z = x - 0.2, h - 0.177, z + 1.51
        elif 1080 <= i < 1440:
            x, h, z = x + 8.88, h + 0.233, z + 0.25
        else:
            continue
        struct.pack_into("<3f", vals, 12 * i, x, h, z)
    points = memoryview(vals).cast("f")
    doc["accessors"][12].update(
        min=[min(points[i::3]) for i in range(3)],
        max=[max(points[i::3]) for i in range(3)],
    )
    chunks[12] = vals
