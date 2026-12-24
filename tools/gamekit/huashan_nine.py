# SPDX-License-Identifier: MIT
"""North access galleries immediately above the No. 9 parcel counter.

Use the public corridor side of the local 12/13 model (build_v11 guard
and door_and_window, retained in V13). Its paired bowed balconies belong
on the opposite elevation. Register bays to the original stepped slabs.
"""

import struct

from huashan_dorms import BAY, FLOOR, Edge, _line

PORCELAIN = "f5f4ed"
IVORY = "d5cfc0"
STEEL = "aeb3b6"
CERAMIC = "acc1b7"
BRICK = "af6356"

WALL = 282.922
# Each run extends to the actual east gable. Only the ground level changes
# from the shop gallery to windows at the parking landing.
EAST = -945.664
SHOP = (-1032.602, -975.903, 15)
BAYS = (
    (SHOP[0], EAST, 23),
    (SHOP[0], EAST, 23),
    (-1028.252, EAST, 21),
    (-1023.902, EAST, 20),
    (-1019.552, EAST, 19),
)


def _cut(doc, chunks):
    """Retire 9's north skin from the lake to the parking-stair gable."""
    node = doc["nodes"][2]
    if node["name"] != "hscourts-614119148-1":
        raise ValueError("9 栋北翼网格有变")
    points = list(struct.iter_unpack("<3f", chunks[8]))
    out = bytearray()
    old = chunks[11]
    rooms = [0] * 5
    rails = [0] * 5
    posts = 0
    for i, face in enumerate(struct.iter_unpack("<3H", old)):
        xyz = [points[j] for j in face]
        if all(p[2] < -282.93 for p in xyz):
            x, z, y = zip(*xyz)
            a, b = min(x), max(x)
            near, far = -max(y), -min(y)
            low, high = min(z), max(z)
            level = min(4, max(0, int((low - 3.93) / FLOOR)))
            left, right, _ = BAYS[level]
            if left < a and b < right and far < 283.6 and 3.94 <= low and high < 20.05:
                rooms[level] += 1
                continue
            # The stock 15 x 18 cm uprights extended right through the
            # independent parking stair. Include their buried feet and caps.
            if (
                b - a < 0.151
                and all(min(abs(-v - 284.072), abs(-v - 284.252)) < 0.001 for v in y)
                and a > SHOP[0] + 0.25
                and b < EAST - 0.25
                and (high - low > 2.8 or high - low < 0.002)
            ):
                posts += 1
                continue
            if level and 284.105 < near and far < 284.32:
                l, r, _ = BAYS[level - 1]
                floor = 3.95 + level * FLOOR
                if (
                    l - 0.03 < a
                    and b < r + 0.03
                    and floor - 0.003 <= low
                    and high < floor + 1.061
                ):
                    rails[level] += 1
                    continue
        out.extend(old[i * 6 : i * 6 + 6])
    if (
        rooms != [332, 494, 438, 424, 410]
        or rails[1:] != [count * 38 for _, _, count in BAYS[:-1]]
        or posts != 12 * sum(n - 1 for _, _, n in BAYS[1:])
    ):
        raise ValueError(f"9 栋北廊开间与原模型不符 {rooms} {rails} {posts}")
    chunks[11] = out
    doc["accessors"][11]["count"] = len(out) // 2
    node["extras"]["sourceSpans"][0][1] = len(out) // 6
    return (len(out) - len(old)) // 6


def fascia(e, z):
    # One folded section, including the two exposed returns. The 46 mm
    # lip meets the original slab at depth 1.33, without painting over
    # its upper face. Keep the inset strip clear of both porcelain courses.
    for lo, hi, depth, first, last, colour in (
        (-0.60, -0.40, 1.376, 1.278, 1.348, PORCELAIN),
        (-0.40, -0.28, 1.348, None, None, CERAMIC),
        (-0.28, 0.0, 1.376, 1.348, 1.330, PORCELAIN),
    ):
        e.wall(depth, z + lo, hi - lo, colour)
        for a, b, h in ((first, depth, lo), (depth, last, hi)):
            if a is not None and b is not None:
                e.m.mesh(
                    [
                        e.p(u, d, z + h)
                        for u, d in ((0, a), (e.length, a), (e.length, b), (0, b))
                    ],
                    [(0, 1, 2, 3)],
                    PORCELAIN,
                )
        for u in (0, e.length):
            e.m.mesh(
                [
                    e.p(u, d, z + h)
                    for d, h in ((1.278, lo), (depth, lo), (depth, hi), (1.278, hi))
                ],
                [(0, 1, 2, 3) if not u else (3, 2, 1, 0)],
                colour,
            )


def sash(e, u, z, code):
    # Keep the registered ground openings. Deep jambs and a projecting
    # sill enclose the two sliding lights and the vent above each one.
    e.face(u, 0.017, z + 0.76, 2.47, 1.86, "7c655d")
    e.face(u, 0.029, z + 0.794, 2.34, 1.74, "4f6269")
    for side in (-1, 1):
        x = u + side * 0.565
        d = 0.072 + side * 0.019
        pane = ("86a6ac", "8aa3a8", "73989c", "839fa8")[(code + side) % 4]
        e.face(x, d, z + 0.88, 1.095, 1.228, pane)
        e.face(x, 0.066, z + 2.165, 1.095, 0.343, "a1b9bf")
        e.box(u + side * 1.168, 0.111, z + 1.68, 0.092, 0.203, 1.79, PORCELAIN)
        e.box(u + side * 1.105, 0.089, z + 1.676, 0.038, 0.131, 1.716, IVORY)
        e.box(u + side * 0.028, d + 0.036, z + 1.51, 0.036, 0.062, 1.27, IVORY)
        e.box(u + side * 0.053, d + 0.068, z + 1.37, 0.02, 0.029, 0.135, "4f6166")
        # Narrow shadow just below the transom, on the inside of the pane.
        e.face(x, d + 0.003, z + 2.036, 1.084, 0.071, "68868d")
    e.box(u, 0.092, z + 2.34, 0.05, 0.081, 0.351, IVORY)
    e.box(u, 0.111, z + 2.135, 2.325, 0.147, 0.066, IVORY)
    e.box(u, 0.102, z + 2.552, 2.42, 0.20, 0.085, PORCELAIN)
    e.box(u, 0.139, z + 0.828, 2.503, 0.285, 0.095, PORCELAIN)
    e.box(u, 0.085, z + 0.765, 2.463, 0.198, 0.038, "b1ada8")


def soffit(e, top):
    # Light underside and suspended cable tray from the 12/13 corridors.
    e.box(e.length / 2, 0.661, top - 0.016, e.length, 1.312, 0.025, "d2dae0")
    e.box(e.length / 2, 0.597, top - 0.119, e.length, 0.233, 0.068, "939ea9")
    for side in (-1, 1):
        e.box(
            e.length / 2,
            0.597 + side * 0.125,
            top - 0.101,
            e.length,
            0.018,
            0.109,
            "bfc8ce",
        )


def parapet(e, deck):
    fascia(e, deck)
    e.wall(1.366, deck, 0.675, BRICK)
    e.box(e.length / 2, 1.308, deck + 0.704, e.length, 0.18, 0.069, PORCELAIN)


def _guard(s, run, z):
    west, east, n = run
    # A short, open run of five metal bars alternating with a white-capped
    # brick panel. The top handrail is thicker. No free-standing stanchions.
    e = Edge(s, (east, WALL), (west, WALL))
    guard(e, n, z)


def guard(e, n, z):
    pitch = e.length / n
    if z > 4:
        # V11's projecting twin white ceramic courses framing an inset
        # sage band. The old floor slab stays intact behind this fascia.
        fascia(e, z)
    for i in range(n):
        start = i * pitch
        rail = 1.26
        w = pitch - rail
        for h in (0.16, 0.35, 0.54, 0.73, 0.92):
            t = 0.047 if h == 0.92 else 0.031
            e.box(start + rail / 2, 1.242, z + h, rail, 0.033, t, STEEL)
        for u in (0.021, rail - 0.021):
            e.box(start + u, 1.242, z + 0.46, 0.035, 0.041, 0.92, STEEL)
        u = start + rail + w / 2
        # Seat the plinth in the slab. The brick touches the plinth and cap
        # across its full width. Neither joint needs a second painted plane.
        e.box(u, 1.241, z + 0.044, w, 0.202, 0.112, IVORY)
        corners = [
            e.p(u + du, 1.241 + dv)
            for du, dv in (
                (-w / 2, 0.086),
                (w / 2, 0.086),
                (w / 2, -0.086),
                (-w / 2, -0.086),
            )
        ]
        for a, b in zip(corners, corners[1:] + corners[:1]):
            _line(e.m, a, b, z + 0.10, 0.8, BRICK)
        e.box(u, 1.241, z + 1, w + 0.019, 0.234, 0.20, PORCELAIN)
        e.face(u, 1.36, z + 0.906, w, 0.012, IVORY)
        for side in (-1, 1):
            e.face(u + side * (w / 2 - 0.014), 1.333, z + 0.10, 0.028, 0.8, IVORY)


def _room(e, bx, pitch, z, ceiling, code):
    # Keep the door and two square windows at their actual 12/13 heights.
    # Only lateral spacing changes to accommodate the registered 9 bays.
    k = pitch / BAY
    door = bx + 2.48 * k
    e.face(door, 0.014, z + 0.012, 1.068, 2.47, "7c6356")
    e.face(door, 0.029, z + 0.043, 0.918, 1.97, "dad8d2")
    for sign in (-1, 1):
        e.box(door + sign * 0.489, 0.052, z + 1.242, 0.066, 0.091, 2.45, PORCELAIN)
    e.box(door, 0.052, z + 2.036, 1.029, 0.108, 0.074, PORCELAIN)
    e.box(door, 0.052, z + 2.443, 1.036, 0.112, 0.055, PORCELAIN)
    e.face(door - 0.349, 0.053, z + 0.90, 0.048, 0.189, "21262b")
    e.box(door - 0.287, 0.072, z + 1.01, 0.152, 0.056, 0.024, "262930")
    e.face(door, 0.039, z + 1.61, 0.15, 0.071, "fff8e9")
    e.face(door - 0.624, 0.029, z + 1.555, 0.166, 0.094, "245438")
    e.face(door - 0.624, 0.027, z + 1.383, 0.184, 0.123, IVORY)
    # Upper hinged vent. The sill projects past its top edge.
    outer = 0.104 if code % 3 == 0 else 0.209
    corners = [
        e.p(door + u, d, z + h)
        for u, d, h in (
            (-0.455, outer, 2.106),
            (0.455, outer, 2.106),
            (0.455, 0.091, 2.412),
            (-0.455, 0.091, 2.412),
        )
    ]
    e.m.mesh(corners, [(0, 1, 2, 3)], "bcc8ce" if code % 4 else "9eaeb5")
    for i, a in enumerate(corners):
        e.m.beam(a, corners[(i + 1) % 4], 0.031, 0.026, "f6f0de")
    for j, u in enumerate((1.48, 3.52)):
        win = bx + u * k
        e.face(win, 0.015, z + 1.79, 0.68, 0.686, "8b7667")
        e.face(win, 0.029, z + 1.817, 0.635, 0.63, "efe9d6")
        tone = ("a2b5bd", "c8d3d9", "b4c2cd", "97acb8", "c0cbd1")[(code + j * 3) % 5]
        if j == 1 and code % 3 == 1:
            # Hinged casement left ajar in the same rhythm as build_v11.
            e.face(win, 0.041, z + 1.86, 0.551, 0.543, "596975")
            flap = Edge(e.m, e.p(win - 0.27, 0.064), e.p(win + 0.16, 0.399))
            flap.wall(0, z + 1.86, 0.543, tone)
            for x in (0, flap.length):
                flap.box(x, 0, z + 2.132, 0.025, 0.038, 0.566, IVORY)
            for h in (1.86, 2.403):
                flap.box(flap.length / 2, 0, z + h, flap.length, 0.038, 0.025, IVORY)
        else:
            e.face(win, 0.041, z + 1.86, 0.551, 0.543, tone)
        e.box(win, 0.061, z + 1.816, 0.709, 0.117, 0.037, IVORY)
    # The cross beam ends inside the ceiling finish. Its upper face used
    # to coincide with the underside of the original structural slab.
    e.box(bx + 0.104, 0.62, ceiling - 0.0665, 0.166, 1.225, 0.103, IVORY)
    e.box(bx + 0.30, 0.597, ceiling - 0.163, 0.023, 0.294, 0.023, "535e63")
    if code % 2 == 0:
        pos = e.p(bx + pitch * 0.53, 0.821, ceiling - 0.044)
        e.m.cylinder(pos, 0.155, 0.087, "dad7cd", 10)
        e.m.cylinder((*pos[:2], ceiling - 0.111), 0.128, 0.049, "ffffed", 10)


def install(doc, chunks, s):
    delta = _cut(doc, chunks)
    for level, (west, east, n) in enumerate(BAYS):
        # Original shelf-bearing beams are integral to the dormitory.
        # The parcel ceiling completes the first landing at z = 3.98.
        z = 3.95 + level * FLOOR if level else 3.987
        ceiling = 3.95 + (level + 1) * FLOOR - 0.36 + (0.67 if level == 4 else 0)
        e = Edge(s, (east, WALL), (west, WALL))
        soffit(e, ceiling)
        if level == len(BAYS) - 1:
            parapet(e, ceiling + 0.36)
        if not level:
            parking = Edge(s, (east, WALL), (SHOP[1], WALL))
            parking.wall(0.005, 3.95, FLOOR - 0.36, BRICK)
            for i in range(8):
                sash(parking, (i + 0.5) * parking.length / 8, 3.95, i)
            west, east, n = SHOP
            e = Edge(s, (east, WALL), (west, WALL))
        e.wall(0.005, z, ceiling - z, BRICK)
        _guard(s, BAYS[level - 1] if level else SHOP, z)
        for i in range(n):
            _room(e, i * e.length / n, e.length / n, z, ceiling, level * 3 + i)
        # Pipes on the back wall sit behind the rails and terminate at the slab.
        for j in range(1, n, 2):
            u = (j + 0.129) * e.length / n
            for side in (0, 0.122):
                e.m.cylinder(
                    e.p(u + side, 0.083, (z + ceiling) / 2),
                    0.043,
                    ceiling - z,
                    "d5cdbf",
                    8,
                )
            for h in (0.28, 2.19):
                e.box(u + 0.061, 0.10, z + h, 0.243, 0.112, 0.043, "b5ada1")
        e.box(e.length / 2, 0.171, ceiling - 0.133, e.length, 0.053, 0.058, "cfbfaf")
        if level == 0:
            # The shop soffit only supports the centre of the gallery.
            # Continue the slab to the original west gable and to the
            # first whole bay east of the delivery cabinets.
            for a, b in ((west, -1018.60), (-978.10, east)):
                e.box(
                    east - (a + b) / 2, 0.679, z - 0.13, b - a, 1.358, 0.23, PORCELAIN
                )
            # Seal the underside at the transition between the shop slab
            # and the outer landing without lowering the usable doorway.
            e.box(e.length / 2, 0.667, 3.733, e.length, 1.312, 0.021, PORCELAIN)
            e.box(e.length / 2, 1.359, 3.854, e.length, 0.044, 0.249, PORCELAIN)
            for h in (0.16, 0.35, 0.54, 0.73, 0.92):
                e.box(0.019, 0.634, z + h, 0.036, 1.238, 0.033, STEEL)
            e.box(e.length / 2, 0.679, z - 0.015, e.length, 1.358, 0.03, IVORY)
            for h in (0.16, 0.35, 0.54, 0.73, 0.92):
                e.box(e.length - 0.019, 0.634, z + h, 0.036, 1.238, 0.033, STEEL)
            e.face(e.length / 2, 1.384, z - 0.184, e.length, 0.081, CERAMIC)
    return delta
