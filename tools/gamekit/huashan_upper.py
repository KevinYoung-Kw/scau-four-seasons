# SPDX-License-Identifier: MIT
"""Register the 12/13 corridor and balcony fittings on the paired lake wings."""

import struct
from itertools import pairwise
from math import cos, pi, sin

import huashan_dorms as dorm
from huashan import footprints
from huashan_dorms import BAY, FLOOR, Edge
from huashan_nine import (
    BRICK,
    CERAMIC,
    IVORY,
    PORCELAIN,
    STEEL,
    _room,
    guard,
    parapet,
    sash,
    soffit,
)


def _runs(scene, number, ring, base, floors):
    # Follow the same terrace cuts as huashan_dorms._pair_terraces.
    # Omit the shared chords over the two passages through the rotunda.
    if number == 8:
        wings = (ring[:11], ring[16:22])
        link = ring[10:17] + ring[21:] + ring[:1]
    else:
        wings = (ring[:4] + ring[22:], ring[13:18])
        link = ring[3:14] + ring[17:23]
    chords = {
        frozenset((a, b)) for a, b in pairwise(link + link[:1]) if abs(a[0] - b[0]) > 7
    }
    for wing in wings:
        west = min(wing)
        axis = Edge(scene, west, (max(wing)[0], west[1]))
        for level in range(4):
            step = 4.35 if number == 8 else 4.85
            face = dorm._cut_end(wing, axis, level * step, 1) if level else wing
            for a, b in pairwise(face + face[:1]):
                e = Edge(scene, a, b)
                if abs(e.x) < 0.7 or e.length < 3.3 or frozenset((a, b)) in chords:
                    continue
                # The whole north edge of No.9, including the parking
                # frontage at the east, is owned by huashan_nine.
                if number == 8 and a[1] > 282.9 and b[1] > 282.9:
                    continue
                start = floors - 4 + level if level else 0
                for idx in range(start, start + (1 if level else floors - 3)):
                    z = base + idx * FLOOR
                    n = max(1, round(e.length / 3.86))
                    yield e, n, idx, z, idx == floors - 1


def _unit(e, x, z):
    # Split-system unit mounted on a shared balcony boundary. The fan
    # guard stands clear of the recess on a pair of galvanized brackets.
    e.box(x, 1.566, z + 0.283, 0.842, 0.334, 0.566, "dadee0")
    for sign in (-1, 1):
        e.box(x + sign * 0.314, 1.527, z - 0.024, 0.056, 0.523, 0.044, "919eaa")

    def ring(r, depth):
        return [
            e.p(x + 0.083 + r * cos(k * pi / 8), depth, z + 0.283 + r * sin(k * pi / 8))
            for k in range(16)
        ]

    e.m.mesh(ring(0.239, 1.737), [list(range(16))], "25323d")
    for i in range(5):
        a = i * 2 * pi / 5
        e.m.mesh(
            [
                e.p(x + 0.083 + r * cos(a + t), 1.744, z + 0.283 + r * sin(a + t))
                for r, t in (
                    (0.026, 0),
                    (0.199, 0.19),
                    (0.219, 0.61),
                    (0.129, 0.79),
                    (0.04, 0.52),
                )
            ],
            [(0, 1, 2, 3, 4)],
            "485766",
        )
    e.m.mesh(ring(0.04, 1.752), [list(range(16))], "a4adb4")
    for a in (0, pi / 4, pi / 2, 3 * pi / 4):
        e.m.beam(
            e.p(x + 0.083 - 0.239 * cos(a), 1.759, z + 0.283 - 0.239 * sin(a)),
            e.p(x + 0.083 + 0.239 * cos(a), 1.759, z + 0.283 + 0.239 * sin(a)),
            0.01,
            0.01,
            "7c8792",
        )
    e.face(x - 0.284, 1.736, z + 0.411, 0.11, 0.05, "506f7f")


def _balcony(e, u, w, z, top, code):
    # Central 88 cm door with two sash windows, a transom and tile sills.
    # The original pair bow stays in the slab at the outer edge.
    k = w / BAY
    e.face(u, 0.025, z + 0.012, 1.00, 2.37, PORCELAIN)
    e.face(u, 0.048, z + 0.045, 0.88, 2.00, "aabfc3")
    e.face(u, 0.051, z + 0.06, 0.874, 0.594, "e3e0d2")
    e.face(u, 0.049, z + 2.115, 0.88, 0.234, "94acaf")
    e.box(u + 0.332, 0.078, z + 1, 0.046, 0.058, 0.18, "20282d")
    for side in (-1, 1):
        e.box(u + side * 0.47, 0.068, z + 1.19, 0.060, 0.136, 2.36, PORCELAIN)
    e.box(u, 0.073, z + 2.085, 0.88, 0.139, 0.06, IVORY)
    for side in (-1, 1):
        x = u + side * 1.21 * k
        col = ("698b93", "76999f", "6e9197", "73989c", "708b92")[(code + side) % 5]
        e.face(x, 0.023, z + 0.94, 1.06 * k, 1.44, PORCELAIN)
        e.face(x, 0.045, z + 0.99, 0.962 * k, 1.34, col)
        e.face(x, 0.059, z + 0.98, 0.041, 1.36, IVORY)
        e.face(x, 0.063, z + 2.055, 1.0 * k, 0.042, IVORY)
        e.box(x, 0.086, z + 0.918, 1.137 * k, 0.159, 0.042, PORCELAIN)
    e.box(u, 0.65, top - 0.232, w - 0.09, 0.034, 0.034, "b8b7ad")
    # Keep the middle of the balcony clear for the hinged door.
    for side in (-1, 1):
        e.box(u + side * (w / 2 - 0.365), 0.65, top - 0.112, 0.022, 0.022, 0.224, STEEL)
    for j in range(2 + code % 3):
        dx = (-1 if j % 2 else 1) * (w * 0.5 - 0.423 - (j // 2) * 0.285)
        y = 0.652 + 0.009 * j
        h = 0.58 + 0.08 * ((j + code) % 4)
        c = ("9aabaf", "647185", "e7d9ce", "8c7669", "506777", "928e89")[(j + code) % 6]
        e.face(u + dx, y, top - 0.37 - h, 0.283, h, c)
        e.face(u + dx, 0.663, top - 0.374, 0.016, 0.14, "a19c94")
        e.face(u + dx, y + 0.006, top - 0.417, 0.318, 0.127, c)


def _over_windows(e):
    # Only No.11's south wall has a complete exposed storey underneath.
    return 300.9 < e.a[1] < 301.3 and e.x > 0


def _bow(e, n, h, slab=False):
    # A 2-room chord has three original beam facets and six rail panels.
    # For an unpaired end bay use the same radius over one room.
    pitch = e.length / n
    for i in range(0, n, 2):
        rooms = min(2, n - i)
        parts = rooms + 1
        run = pitch * rooms
        for j in range(parts):
            a, b = (i * pitch + run * k / parts for k in (j, j + 1))
            da, db = (1.302 + dorm._sag(run, k / parts) for k in (j, j + 1))
            p, q = e.p(a, da), e.p(b, db)
            if slab:
                x, y = e.p(a, 0), e.p(b, 0)
                dorm._line(e.m, p, q, h - 0.25, 0.25, PORCELAIN)
                dorm._line(
                    e.m,
                    e.p(a, da + 0.012),
                    e.p(b, db + 0.012),
                    h - 0.201,
                    0.084,
                    dorm.CERAMIC,
                )
                for height, col in ((h, dorm.CONCRETE), (h - 0.25, dorm.SHADE)):
                    dorm._quad(e.m, col, *(dorm._up(t, height) for t in (p, q, y, x)))
            # Continue the double ceramic courses round each bow. Their
            # front edges stay outside the retained structural slab.
            for dz, rise, reach, col in (
                (-0.60, 0.20, 0.08, PORCELAIN),
                (-0.40, 0.12, 0.055, CERAMIC),
                (-0.28, 0.28, 0.08, PORCELAIN),
            ):
                pa, pb = e.p(a, da + reach), e.p(b, db + reach)
                dorm._line(e.m, pa, pb, h + dz, rise, col)
                dorm._quad(e.m, IVORY, *(dorm._up(t, h + dz) for t in (pa, pb, q, p)))
                if dz == -0.28:
                    dorm._quad(
                        e.m, PORCELAIN, *(dorm._up(t, h) for t in (pa, pb, q, p))
                    )

            # Split rails at the same apartment boundaries as the V11
            # infills. A continuous bar would pass through the brick and
            # in front of the air conditioners at the crest of each bow.
            def depth(x, da=da, db=db, a=a, b=b):
                return da + (db - da) * (x - a) / (b - a)

            for k in range(i, i + rooms):
                left = max(
                    a, k * pitch + (0.0 if k == 0 else (0.60 if k % 2 else 0.14))
                )
                right = min(
                    b,
                    (k + 1) * pitch
                    - (0.0 if k + 1 == n else (0.14 if k % 2 else 0.60)),
                )
                if right <= left:
                    continue
                for offset in (0.17, 0.37, 0.57, 0.77, 0.95):
                    dorm._line(
                        e.m,
                        e.p(left, depth(left)),
                        e.p(right, depth(right)),
                        h + offset,
                        0.043 if offset > 0.90 else 0.034,
                        STEEL,
                    )
                for x in (left, (left + right) * 0.5):
                    e.face(x, depth(x), h, 0.042, 1, STEEL)
                if right < b:
                    e.face(right, depth(right), h, 0.042, 1, STEEL)
        if i + rooms == n:
            e.face(b, db, h, 0.042, 1, STEEL)
    if slab:
        for u in (0, e.length):
            dorm._line(e.m, e.p(u, 0), e.p(u, 1.302), h - 0.25, 0.25, PORCELAIN)


def _render(e, n, idx, z, roof):
    pitch = e.length / n
    top = z + FLOOR - 0.36 + (0.67 if roof else 0)
    if e.x < 0:
        soffit(e, top)
    else:
        e.box(e.length / 2, 0.654, top - 0.016, e.length, 1.30, 0.025, "d2dae0")
    # Behind surveyed door leaves and window frames. Never cover
    # a doorway with a simulated room or place a post at a landing.
    e.wall(0.005, z, top - z, BRICK)
    if _over_windows(e) and not idx:
        _bow(e, n, z, slab=True)
    if idx or _over_windows(e):
        for i in range(n):
            if e.x < 0:
                _room(e, i * pitch, pitch, z, top, i + idx * 7)
            else:
                _balcony(e, (i + 0.5) * pitch, pitch, z, top, 3 * i + idx)
                if i:
                    x = pitch * i
                    e.box(x, 0.62, (z + top) * 0.5, 0.113, 1.218, top - z, BRICK)
                    e.box(x, 1.216, (z + top) * 0.5, 0.245, 0.228, top - z, PORCELAIN)
                    if not i % 2:
                        # One low unit spanning a pair of rooms, as in
                        # the rendered 13 courtyard, with its own backplate.
                        e.box(x, 1.347, z + 0.539, 0.65, 0.082, 0.435, "9ba8b0")
                        _unit(e, x, z + 0.27)
                        e.box(
                            x + 0.278,
                            1.265,
                            z + (top - z) / 2,
                            0.076,
                            0.076,
                            top - z,
                            IVORY,
                        )
                    else:
                        # The original brick block overlapped both white
                        # courses all the way out to their end faces. Keep
                        # the actual bed joint on either side of the infill.
                        points = [
                            e.p(x + u, 1.416 + d)
                            for u, d in (
                                (-0.6, 0.076),
                                (0.6, 0.076),
                                (0.6, -0.076),
                                (-0.6, -0.076),
                            )
                        ]
                        for a, b in pairwise(points + points[:1]):
                            dorm._line(e.m, a, b, z + 0.116, 0.8415, BRICK)
                        e.box(x, 1.416, z + 0.058, 1.20, 0.191, 0.116, PORCELAIN)
                        e.box(x, 1.416, z + 1.018, 1.20, 0.208, 0.121, PORCELAIN)
        if e.x < 0:
            for i in range(1, n, 2):
                e.box(
                    pitch * i + 0.22,
                    0.089,
                    (z + top) * 0.5,
                    0.09,
                    0.09,
                    top - z,
                    "d8d5c7",
                )
    # Guards run along the slab BELOW a setback, even on the open terrace.
    if roof:
        parapet(e, top + 0.36)
        return
    h = z + FLOOR
    if e.x < 0:
        guard(e, n, h)
    else:
        _bow(e, n, h)


def _retire(doc, chunks, slot, runs, base):
    # Separate the skins rather than cutting a rectangular void through a
    # whole wing. Keep slab faces, corner returns, ground doors and stairs.
    pts = list(struct.iter_unpack("<3f", chunks[4 * slot]))
    ids = chunks[4 * slot + 3]
    out = bytearray()
    groups = {}
    frames = set()
    for e, n, i, z, roof in runs:
        groups.setdefault(i, []).append((e, z, roof))
    for j, tri in enumerate(struct.iter_unpack("<3H", ids)):
        v = [pts[t] for t in tri]
        low, high = min(p[1] for p in v), max(p[1] for p in v)
        remove = False
        level = int((low - base + 0.003) // FLOOR)
        # Old full-height posts sometimes extend below a slab. Replace
        # only the 15 by 18 cm uprights precisely on the exposed wing edges.
        # No end wall, return, entrance or stair has this section.
        if high - low > 2.8 or high - low < 0.002:
            # All setbacks are collinear with the full ground run. Check
            # against that line so the old roof caps disappear as well.
            for e, _, _ in groups[0]:
                ud = [e.local((x, -y)) for x, h, y in v]
                us, ds = zip(*ud)
                if (
                    min(us) > 0.3
                    and max(us) < e.length - 0.3
                    and max(us) - min(us) < 0.151
                    and all(min(abs(t - 1.15), abs(t - 1.33)) < 0.001 for t in ds)
                ):
                    remove = True
                    break
        for i in (level, level - 1):
            for e, z, roof in groups.get(i, ()):
                if high > z + FLOOR + 1.18 or low < z - 0.003:
                    continue
                ud = [e.local((x, -y)) for x, h, y in v]
                if any(t < -0.035 or t > e.length + 0.035 for t, d in ud):
                    continue
                near, far = min(d for t, d in ud), max(d for t, d in ud)
                if i == 0 and not _over_windows(e):
                    # Read the rectangle of each existing opening off the
                    # native facade. Original entrances intentionally skip
                    # some bays, so never infer these from spacing alone.
                    us = [t for t, _ in ud]
                    if (
                        abs(near - 0.025) < 0.001
                        and abs(far - 0.025) < 0.001
                        and abs(low - z - 0.78) < 0.001
                        and abs(high - z - 2.64) < 0.001
                        and abs(max(us) - min(us) - 2.46) < 0.001
                    ):
                        u = (min(us) + max(us)) / 2
                        key = (e, round(u, 3))
                        if key not in frames:
                            frames.add(key)
                            sash(e, u, z, round(u / 3.86))
                        remove = True
                    elif (
                        z + 0.879 < low <= high < z + 2.512
                        and abs(far - near) < 0.001
                        and min(abs(near - d) for d in (0.042, 0.055, 0.056)) < 0.001
                    ):
                        remove = True
                    elif (
                        z + 0.16 < low <= high < z + 0.79
                        # Narrow door kick panels are at 114 mm and remain.
                        and (abs(near - 0.018) < 0.001 or 0.351 < near < 0.375)
                        and far < 0.375
                    ):
                        # Replace each octagonal stock outdoor unit once.
                        if (
                            abs(near - 0.352) < 0.001
                            and abs(far - 0.352) < 0.001
                            and abs(high - low - 0.566) < 0.001
                            and abs(max(us) - min(us) - 0.842) < 0.001
                        ):
                            u = (min(us) + max(us)) / 2
                            key = (e, round(u, 3), "ac")
                            if key not in frames:
                                frames.add(key)
                                outer = Edge(e.m, e.p(0, -1.35), e.p(e.length, -1.35))
                                _unit(outer, u, z + 0.18)
                        remove = True
                if (
                    (i > 0 or _over_windows(e))
                    and near > 0.009
                    and far < 0.43
                    and high < z + FLOOR - 0.18
                ):
                    remove = True
                if (
                    not roof
                    and near > 1.08
                    and far < 1.62
                    and low >= z + FLOOR - 0.003
                    and high > z + FLOOR + 0.005
                ):
                    remove = True
            if remove:
                break
        if not remove:
            out.extend(ids[6 * j : 6 * j + 6])
    chunks[4 * slot + 3] = out
    count = len(out) // 6
    doc["accessors"][4 * slot + 3]["count"] = 3 * count
    doc["nodes"][slot]["extras"]["sourceSpans"][0][1] = count
    return count - len(ids) // 6


def install(doc, chunks, scene):
    rings = {
        b["id"]: [tuple(p) for p in b["xy"][:-1]] for b in footprints()["buildings"]
    }
    delta = 0
    for number, slots, base, floors in [(10, (3,), 5.82, 6), (8, (1, 2), 3.95, 5)]:
        ident = dorm.BLOCKS[number]
        runs = list(_runs(scene, number, rings[ident], base, floors))
        for slot in slots:
            if not doc["nodes"][slot]["name"].startswith(f"hscourts-{ident}-"):
                raise ValueError("华山宿舍网格编号已变")
            delta += _retire(doc, chunks, slot, runs, base)
        for run in runs:
            _render(*run)
    return delta
