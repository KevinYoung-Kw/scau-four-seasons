# SPDX-License-Identifier: MIT
"""West court and lake-side gallery of the accessible 12/13 dormitories."""

import gzip
import json
import struct
from itertools import pairwise
from math import atan2, cos, sin, tau
from random import Random

import huashan_lake as lake
from huashan_pages import _axis, _contact_triangle, _page
from huashan_streets import LEVEL, SHORE, projection
from road_preview import _filename, _read
from runtime import regular, sha

# The original white and red mosaic has two flights of six treads.
# Keep the west entrance tied to the lake path and derive the court,
# adjoining galleries and garden levels from the measured riser.
LOW = -2.34
RISE = 0.15
FLIGHT = 6
COURT = LOW + 2 * FLIGHT * RISE
DROP = 2.71 - COURT
SILL = 2.99 - DROP
CHARGING_BED = -1.65


def blend(v):
    return min(1, max(0, v))


def shore(x, y):
    d, h = min(
        (distance, LEVEL[i] + t * (LEVEL[i + 1] - LEVEL[i]))
        for i, (a, b) in enumerate(pairwise(SHORE[:5]))
        for distance, t in [projection((x, y), a, b)]
    )
    return d, h


def inside(x, y):
    return -1123 <= x < -1012 and 365 <= y <= 414 and (x < -1090 or y < 413)


def south_verge(x, y):
    # Three grass triangles at the south foot of No. 12 span the y=365
    # seam. Bind their outer tips to the same terrain as the apron.
    return -1075 < x < -1062 and 363.99 <= y < 365


def grade_at(x, y):
    d, road = shore(x, y)
    if y < 391 and d < 4.2:
        return road, 0
    # The lower paved landing adjoins two flights of tiled steps. Leave the
    # native heightfield a little below the finished floor throughout.
    h = LOW - 0.08 + blend((x + 1086) / 5) * (COURT - LOW)
    if y < 378:
        h += blend((378 - y) / 12) * (road + 0.12 - h)
        # The lake-road level previously extended right through the outer
        # wall of No. 12. Meet the charging apron here, then return to the
        # original interior grade behind the wall and at the west corner.
        if 365 <= y < 371:
            h += blend((371 - y) / 3) * blend((d - 4.1) / 6) * (CHARGING_BED - h)
    if x < -1090 and y < 399:
        h = road + (h - road) * blend((d - 4.2) / 8)
    if y > 391:
        lane_dist, lane = lake.profile(x, y)
        edge = blend((y - 391) / 10)
        if x < -1106:
            edge = max(edge, blend((x * -1 - 1106) / 7) * blend((y - 391) / 8))
        h += edge * (lane - h)
        if lane_dist >= -4:
            h = lane
    # Keep the east tower entrance, north fork and adjacent sites fixed.
    east = -1012
    w = min(1, (east - x) / 13, (414 - y) / 9, (x + 1123) / 4)
    if y > 391:
        w = min(w, (412 - y) / 8, 1 - blend((x + 1055) / 38) * blend((y - 399) / 5))
    elif d < 6:
        w = min(w, (d - 4.2) / 1.8)
    return h, blend(w)


def grade(g, change):
    # The campus uses a 2 m grid. Replace its old bank, including detail
    # offsets from the previous, much higher gallery and lake-side ramp.
    for i in list(g.fine):
        x, y = i % 6401 * 0.5 - 1600, 1152 - i // 6401 * 0.5
        if inside(x, y) and grade_at(x, y)[1] >= 0.95:
            del g.fine[i]
    for x in range(-1122, -1012, 2):
        for y in range(366, 414, 2):
            if inside(x, y):
                h, w = grade_at(x, y)
                if w > 0 and not (y > 402 and lake.inside(x, y)):
                    change(x, y, h, w)
    for j in range(-2200, -2032):
        x = j / 2
        h, w = grade_at(x, 365)
        change(x, 365, h, w)


def lower(x, y, h):
    # Do not stretch the room doors and bikes. Transfer the change of
    # storey height into the wall between the lintel and the next slab.
    if not (-1108.4 < x < -1013.8 and 366.45 < y < 402.85 and 0.7 < h < 5.94):
        return h
    if x < -1088 and y < 375.5 or x < -1097 and y < 391:
        return h
    # Keep the outer rails at their original height, and retain all
    # mouldings and the ceramic tilework on both sides of the stairs.
    if -1097 <= x <= -1091.1 and 375.5 <= y <= 390.2 or h <= 1.18:
        return h + LOW - 1.18
    if h < 2.71:
        return LOW + (COURT - LOW) * (h - 1.18) / (2.71 - 1.18)
    return h - DROP * blend((5.94 - h) / 0.33)


def display(site, fit, ground, placements, bed):
    # The court includes 83,200 real brick triangles. Baking their common
    # offset into the four derived render pages keeps the site-fit header
    # below the 8 MB loader limit and avoids losing the herringbone joints.
    atlas = site.world["atlas"]
    bricks = bytes.fromhex("b0654f00")
    apron_side = bytes.fromhex("bab19e00")
    retaining = (bytes.fromhex("95908100"), bytes.fromhex("9c968500"))
    records = {(r["page"], r["chunk"]): r for r in fit["display"]}
    cuts = {}
    for source in [*placements.values(), bed]:
        for cut in source["render"]:
            cuts.setdefault((cut["page"], cut["chunk"]), []).append(cut)
    for row in site.world["atlas"]["pages"]:
        if (
            row[4] > -1013
            or row[7] < -1123
            or row[6] > -365
            or row[9] < -414
            or row[5] > 6
        ):
            continue
        chunks, raw = _page(site, row)
        off = first = 0
        brick_data = None
        page = row[11]
        for j, (n, ox, oh, oz, step, tex) in enumerate(chunks):
            start = off
            frag = first
            first += n
            ink = start + 18 * n
            off = ink + n * (4 if tex < 2 else 9)
            if tex or oh - step * 32768 > 6 or abs(oz + 389) > 25 + step * 32768:
                continue
            key = page, j
            r = records.get(
                key, {"page": page, "chunk": j, "fragment": frag, "faces": n}
            )
            moves = {m: (a, b) for m, a, b in r.get("move", [])}
            omitted = {i for a, k in r.get("omit", []) for i in range(a, a + k)}
            hidden = set()
            previous = {}
            for cut in cuts.get(key, []):
                omitted.update(
                    i for a, k in cut.get("drop", []) for i in range(a, a + k)
                )
                previous.update((3 * m + 1, b) for m, a, b in cut["lower"])
            for i in range(n):
                if i in omitted:
                    continue
                hs = _axis(raw, start, n, i, oh, step, 1)
                if min(hs) > 6 or max(hs) < -5:
                    continue
                xs = _axis(raw, start, n, i, ox, step, 0)
                if min(xs) > -1013 or max(xs) < -1123:
                    continue
                zs = _axis(raw, start, n, i, oz, step, 2)
                if min(zs) > -365 or max(zs) < -414:
                    continue
                material = raw[ink + i : ink + 4 * n : n]
                if (
                    -1096 < sum(xs) / 3 < -1088.55
                    and 375 < -sum(zs) / 3 < 383
                    and material[3] == 0
                    and material[1] > 1.23 * max(material[0], material[2])
                ):
                    # Remove the leaves of the former median planter as
                    # well as the old palms. The landing here is clear.
                    hidden.add(i)
                    continue
                if material == bricks and max(abs(h - 2.71) for h in hs) < 0.01:
                    if brick_data is None:
                        brick_data = bytearray(raw)
                    m = start + 2 * n + i
                    value = round((hs[0] - DROP - oh) / step)
                    if abs(value) > 32767:
                        raise ValueError("华山庭院砖超出模型范围")
                    brick_data[m], brick_data[m + n] = value & 255, value >> 8 & 255
                    continue
                land = material in (
                    b"\x99\xb7\x61\x04",
                    b"\xae\xaa\x99\x00",
                    b"\xb5\xad\x99\x00",
                )
                for k, (x, h, z) in enumerate(zip(xs, hs, zs)):
                    m = i * 9 + k * 3 + 1
                    # Existing placement and road cuts run before site-fit.
                    # Keep the expected input word of any previous operation.
                    before = moves.get(m, (previous.get(m, round((h - oh) / step)),))[0]
                    if (
                        material in retaining
                        and abs(h - 1.06) < 0.008
                        and -1108.5 < x < -1008
                        and 366.45 < -z < 405
                    ):
                        # One unbroken footing spans both wings and the
                        # court. Never tilt its far end up to the east lawn.
                        new = -3.65
                    elif (
                        material == apron_side
                        and -1097 <= x <= -1091
                        and 379 <= -z <= 390
                        and h < 0
                    ):
                        # Buried toe of the original cast landing slab.
                        new = min(LOW - 0.28, ground.height(x, z) - 0.09)
                    elif (
                        material in retaining
                        and -1108.5 < x < -1013.8
                        and 366.45 < -z < 402.85
                    ):
                        # Retaining skirts on the former lawn. The top line
                        # tracks the earth, the footing is always buried.
                        new = ground.height(x, z) - (0.26 if h <= 1.07 else 0.04)
                    elif land:
                        if not (material[-1] and south_verge(x, -z)) and (
                            not inside(x, -z) or grade_at(x, -z)[1] <= 0
                        ):
                            continue
                        new = ground.height(x, z) + (0.003 if material[-1] else 0.037)
                        # The lane is wider at the Xiyuan fork. Keep the
                        # coarse turf of the previous verge below its kerb.
                        if material[-1] and -1124 < x < -1115 and 401.3 < -z < 410:
                            new = min(new, lake.profile(x, -z)[1] - 0.24)
                    else:
                        new = lower(x, -z, h)
                    if new == h:
                        continue
                    after = round((new - oh) / step)
                    if abs(after) > 32767:
                        raise ValueError(
                            ("华山地下层顶点超出范围", key, x, h, z, after)
                        )
                    if before != after:
                        moves[m] = before, after
                    else:
                        moves.pop(m, None)
            if hidden:
                hidden.update(
                    i for a, count in r.get("omit", []) for i in range(a, a + count)
                )
                runs = []
                for i in sorted(hidden):
                    if runs and sum(runs[-1]) == i:
                        runs[-1][1] += 1
                    else:
                        runs.append([i, 1])
                r["omit"] = runs
            if moves:
                r["move"] = [[m, *moves[m]] for m in sorted(moves)]
            if (moves or hidden) and key not in records:
                fit["display"].append(r)

        if brick_data is not None:
            header = json.dumps(chunks, separators=(",", ":")).encode()
            raw = struct.pack("<I", len(header)) + header + brick_data
            data = gzip.compress(raw, mtime=0)
            name = sha(data)[:16]
            # Geometry pages have their own digest directory. Registering a
            # page a second time in manifest.files is rejected by the loader.
            path = f"campus/pages/{name}.gz"
            target = site.root / path
            if target.resolve() != target or not target.is_relative_to(site.root):
                raise ValueError("华山砖铺地分片目录异常")
            if not target.exists():
                with target.open("xb") as stream:
                    stream.write(data)
            if regular(site.root, path).read_bytes() != data:
                raise ValueError("华山砖铺地分片校验失败")
            row[10], row[11] = len(data), name
            stock = atlas["stock"]["pages"]
            if page in stock:
                stock[stock.index(page)] = name
            for r in fit["display"]:
                if r["page"] == page:
                    r["page"] = name
            # One brick page also holds the verge at the charging court.
            # Its turf cuts must address the rebaked page before site fit.
            for source in (*placements.values(), bed):
                for cut in source["render"]:
                    if cut["page"] == page:
                        cut["page"] = name


def contacts(site, fit, ground, world):
    # The building and floor are in the base contact file. Preserve all
    # triangles and all span IDs. Terrain contacts are site-fit operations
    # and are applied after the original land boundary adjustments.
    shape, data = _read(site, site.world["atlas"]["contact"])
    body = bytearray(data)
    records = {r["page"]: r for r in fit["contact"]}
    pages = shape["pages"]
    at = len(data) - 18 * sum(p[3] for p in pages)
    for row in pages:
        tx, tz, name, n, x0, z0, x1, z1 = row
        start = at
        at += 18 * n
        if x0 > -1013 or x1 < -1123 or z0 > -365 or z1 < -414:
            continue
        key = f"surface.{name}.{tx}.{tz}"
        r = records.get(key, {"page": key, "faces": n})
        retired = ()
        if name == "building" and tx == -35 and tz in (-12, -13):
            # Two obsolete contact boxes across the tiled landing. Rails
            # along the stairs and their returns occupy separate spans.
            first = 6 if tz == -12 else 122
            retired = range(first, first + 12)
            for i in retired:
                tri = _contact_triangle(data, start, row, i)
                if any(
                    not (
                        -1091.13 < x < -1090.98
                        and 379.2 < -z < 390.06
                        and 1.10 < h < 2.46
                    )
                    for x, h, z in tri
                ):
                    raise ValueError("12/13 栋西平台的旧挡板编号已变")
        moves = {m: (a, b) for m, a, b in r.get("move", [])}
        for i in range(n):
            for k, (x, h, z) in enumerate(_contact_triangle(data, start, row, i)):
                if name in ("land", "retaining"):
                    if not (name == "land" and south_verge(x, -z)) and (
                        not inside(x, -z) or grade_at(x, -z)[1] <= 0
                    ):
                        continue
                    m = 9 * i + k * 3 + 1
                    before = moves.get(m, (round(h * 100),))[0]
                    level = ground.height(x, z)
                    if name != "land" and h < 1.1:
                        level = -3.65
                    after = round(level * 100)
                    if after != before:
                        moves[m] = before, after
                    else:
                        moves.pop(m, None)
                elif name in ("building", "floor", "footing"):
                    value = lower(x, -z, h)
                    if name == "floor" and tx == -34:
                        # Retire only the old proxy ramps. Contact now follows
                        # the actual treads in _stair_contacts. Keep the centre
                        # landing exactly at the sixth riser (cm archive).
                        if (tz == -13 and i in (86, 87)) or (
                            tz == -12 and i in (71, 72)
                        ):
                            if not (
                                -1087.93 <= x <= -1083.56
                                and 379.34 <= -z <= 389.94
                                and 1.17 < h < 2.72
                            ):
                                raise ValueError("12/13 栋西梯旧坡面编号已变")
                            value = LOW - 1.2
                        elif (tz == -13 and i == 65) or (tz == -12 and i == 50):
                            value = LOW + FLIGHT * RISE
                    if i in retired:
                        # The architecture layer indexes this same page
                        # before site-fit. Keep spans stable in the archive
                        # by retiring the redundant boxes below the soil.
                        value = h - 6.0
                    if (
                        name == "footing"
                        and abs(h - 1.06) < 0.008
                        and -1108.5 < x < -1008
                        and 366.45 < -z < 405
                    ):
                        value = -3.65
                    if value != h:
                        off = start + 2 * (k * 3 + 1) * n + i
                        q = round(value * 100)
                        body[off], body[off + n] = q & 255, q >> 8 & 255
        if moves:
            r["move"] = [[m, *moves[m]] for m in sorted(moves)]
            if key not in records:
                fit["contact"].append(r)
    for e in world["entities"]:
        if e["id"] in ("campus.hs.west", "campus.hs.yard"):
            p = e["p"]
            p[1] = lower(p[0], -p[2], p[1])
            e["anchor"]["target"][1] -= DROP
        elif e["id"].startswith("fleet.commuter.hs-067-"):
            for p in (e["p"], *e["ride"]["access"].values()):
                p[1] -= DROP
    return shape, body


def _stair_contacts(s):
    # Plan dimensions sampled on the south and north edges of the
    # original mosaic. Its axis is rotated 0.003 radians to the grid.
    def point(x, v, h):
        return x - 0.003 * v, 384.635 + v + 0.003 * (x + 1087.903), h

    for start, index in ((-1087.903, 0), (-1085.265, FLIGHT)):
        for tread in range(FLIGHT):
            top = LOW + (index + tread) * RISE
            a = start + 0.28075 * tread
            b = a + 0.28075
            s.step(
                point(a, -5.32, top),
                point(b, -5.32, top),
                point(b, 5.32, top),
                point(a, 5.32, top),
            )


def _flowerbeds(s):
    # The original pair of tapered tiled beds already has a soil mesh.
    # Follow its break lines so the groundcover roots stay on the slope
    # and the coping remains continuous along the middle landing.
    rng = Random(1213)
    for x0, y0 in ((-1090.900, 377.286), (-1090.938, 390.094)):

        def plant(u, v, lift=0, x0=x0, y0=y0):
            x = x0 + u - 0.003 * v
            y = y0 + v + 0.003 * u
            soil = 1.26 + 1.478 * blend((u - 3.272) / 3.928)
            return x, y, lower(x, y, soil) + lift

        s.barriers.append((plant(3.6, 0.935, -0.9), (7.44, 1.94, 2.50), 0.003))
        # Stagger the small folded leaves. The bordering wall shields the
        # first row, and the upper surface slopes away from the path.
        for i in range(35):
            for j in range(9):
                u = 0.18 + i * 0.2 + rng.uniform(-0.038, 0.038)
                v = 0.16 + j * 0.19 + rng.uniform(-0.034, 0.034)
                seed = rng.uniform(0, tau)
                for k in range(4):
                    angle = seed + k * tau / 4
                    a, b = cos(angle), sin(angle)
                    length = rng.uniform(0.105, 0.179)
                    width = rng.uniform(0.034, 0.069)
                    high = rng.uniform(0.054, 0.144)
                    p = u + a * length * 0.59
                    q = v + b * length * 0.59
                    s.mesh(
                        [
                            plant(u, v, -0.006),
                            plant(p + b * width, q - a * width, high * 0.77),
                            plant(u + a * length, v + b * length, high),
                            plant(p - b * width, q + a * width, high * 0.77),
                        ],
                        [(0, 1, 2), (0, 2, 3)],
                        rng.choice(
                            ("617f36", "779445", "587531", "526e32", "688742", "436830")
                        ),
                    )
        # Low, arching evergreen sprays at the western corners of the beds.
        for u, v, size in ((0.74, 0.64, 1.0), (1.55, 1.20, 0.8), (2.13, 0.56, 0.60)):
            for k in range(36):
                a, b = cos(k * 2.4), sin(k * 2.4)
                outer = k / 36
                radius = size * (0.19 + 0.40 * outer)
                up = size * (0.81 - 0.40 * outer)
                blade = []
                for f, w, h in (
                    (0, 0.015, -0.02),
                    (0.22, 0.051, up * 0.76),
                    (0.63, 0.038, up),
                    (1, 0, up * (0.91 - outer * 0.48)),
                ):
                    for sign in (1, -1):
                        blade.append(
                            plant(
                                u + a * radius * f + sign * b * w,
                                v + b * radius * f - sign * a * w,
                                h,
                            )
                        )
                s.mesh(
                    blade,
                    [(0, 2, 3, 1), (2, 4, 5, 3), (4, 6, 5)],
                    rng.choice(("325527", "647e3a", "476d35", "749044", "557938")),
                )


def _west_gallery(s):
    # The western doors sit on the outside edge of the north slab.
    # Continue the tiled surface from that edge up to the existing
    # flowerbed. The corner and the face of the stair remain clear.
    a, b = -1106.035, -1091.102
    edge, wall, top = 390.70, 392.063, SILL - 0.01
    length = b - a

    def p(x, y, h):
        return x, y + (x - a) * 0.003, h

    x = (a + b) * 0.5
    y = (edge + wall) * 0.5
    size = (length, wall - edge, top + 3.5 - 0.089)
    centre = p(x, y, (top - 3.5 - 0.089) * 0.5)
    s.box(centre, size, "87988f", 0.003)
    s.barriers.append((p(x, y, centre[2] - 0.06), size, 0.003))
    # Flush, fine-jointed stoneware on top of the retained plinth.
    s.box(p(x, y, top - 0.046), (length, wall - edge + 0.015, 0.087), "aea99f", 0.003)
    s.box(p(x, edge, top - 0.066), (length, 0.025, 0.12), "ddd9cc", 0.003)
    s.step(p(a, edge, top), p(b, edge, top), p(b, wall, top), p(a, wall, top))
    for i in range(33):
        left = a + i * length / 33 + 0.002
        right = left + length / 33 - 0.004
        for j in range(3):
            near = edge + j * (wall - edge) / 3 + 0.002
            far = near + (wall - edge) / 3 - 0.004
            s.mesh(
                [
                    p(left, near, top + 0.002),
                    p(right, near, top + 0.002),
                    p(right, far, top + 0.002),
                    p(left, far, top + 0.002),
                ],
                [(0, 1, 2, 3)],
                ("d4d1c9", "d1cfc7", "d3d0c8")[(i * i + j) % 3],
            )


def foundations(s):
    _west_gallery(s)
    _stair_contacts(s)
    _flowerbeds(s)

    # Rectangle corners surveyed from the two original floor pages. The
    # dorms have a slight rotation. Keep the plinth just inside the slab
    # and descend below the lowest cell even where the lake road turns.
    def side(a, b, top, inset):
        x0, y0 = a
        x1, y1 = b
        dx, dy = x1 - x0, y1 - y0
        length = (dx * dx + dy * dy) ** 0.5
        x = (x0 + x1) * 0.5 + inset * dy / length
        y = (y0 + y1) * 0.5 - inset * dx / length
        yaw = atan2(dy, dx)
        size = (length, 2 * inset - 0.012, top + 3.52)
        centre = (x, y, (top - 3.52) * 0.5)
        s.box(centre, size, "929b95", yaw)
        s.barriers.append((centre, size, yaw))

    # Restore the walkable contact beneath the tiled inner gallery. The
    # cross passage has its own floor in the original surface archive.
    for a, b in ((-1106.03, -1083.01), (-1079.18, -1033.21)):
        y0 = 392.06 + 0.003 * (a + 1106.08)
        y1 = 392.06 + 0.003 * (b + 1106.08)
        s.step((a, y0, SILL), (b, y1, SILL), (b, y1 + 1.84, SILL), (a, y0 + 1.84, SILL))

    for x, y in ((-1106.08, 402.34), (-1087.30, 377.16)):
        # Clockwise perimeter. Keep the exposed slab return at the west
        # end, and stop at the original east service entrance.
        end = x + 72.87
        dy = 0.003 * 72.87
        south = y - 10.27
        side((x, south), (x, y), SILL - 0.083, 0.07)
        side((x, y), (end, y + dy), SILL - 0.083, 0.07)
        side((end, south + dy), (x, south), SILL - 0.083, 0.07)
        # A double ceramic string course at the intermediate floor line,
        # inset behind the existing columns. No artificial walkable deck.
        for a, b in (
            (x + 0.1, x + 22.55),
            (x + 26.96, x + 53.62),
            (x + 57.85, end - 0.1),
        ):
            for wall in (y - 1.88, south + 1.86):
                u = (a + b) * 0.5
                v = wall + (u - x) * 0.003
                s.box((u, v, 2.43), (b - a, 0.36, 0.285), "e1ded3", 0.003)
                s.box((u, v, 2.435), (b - a, 0.372, 0.068), "799087", 0.003)


def publish(site, shape, body, pending, replace, dumps):
    # Rebind the generated copy of the surface and all dependent layer
    # references. Neither the source atlas nor the engine is overwritten.
    atlas = site.world["atlas"]
    surface = site.manifest["maps"]["campus"]["surface"]
    changes = {}

    def pack(head, buf):
        return gzip.compress(
            struct.pack("<I", len(head)) + head + buf, compresslevel=4, mtime=0
        )

    ref = atlas["contact"]
    old = ref["sha256"]
    surface["contact"] = replace(ref, pack(dumps(shape).encode(), body))
    changes[old] = ref["sha256"]
    finishes = atlas["finishes"]
    header, tail = _read(site, finishes)
    header["contact"] = ref["sha256"]
    surface["finishes"] = replace(finishes, pack(dumps(header).encode(), tail))
    for j, ref in enumerate(atlas["layers"]):
        old = ref["sha256"]
        path = _filename(ref)
        if path in pending:
            raw = gzip.decompress(pending.pop(path))
            n = int.from_bytes(raw[:4], "little")
            data, tail = raw[4 : 4 + n], raw[4 + n :]
        else:
            meta, tail = _read(site, ref)
            data = dumps(meta).encode()
        for a, b in changes.items():
            data = data.replace(a.encode(), b.encode())
            if ref["path"] == "campus/garden.bin.gz":
                # This layer embeds a second finish source after its mesh.
                tail = tail.replace(a.encode(), b.encode())
        site.manifest["files"].setdefault(path, {})
        surface["layers"][j] = replace(ref, pack(data, tail))
        if ref["path"] in ("campus/architecture.bin.gz", "campus/roadbed.bin.gz"):
            changes[old] = ref["sha256"]
