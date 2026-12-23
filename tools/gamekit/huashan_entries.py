# SPDX-License-Identifier: MIT
"""Entrance aprons on the native campus. Survey coordinates are east, north, up.
Only the two new connector halls cross a dorm footprint. The 12/13 basement and its
west landing share a separate finished level with the new lake approach.
"""

import math
from collections import defaultdict
from itertools import pairwise

import huashan_basement as basement
import huashan_court as court15
import huashan_lake as lake
import huashan_lakeside as lakeside
import huashan_parcel as parcel
import huashan_streets as streets
from huashan import corridor, portals
from huashan_landmarks import PLANTS
from huashan_pages import _axis, _page
from huashan_scene import tint
from road_mesh import joins

# East face, west face, centre northing, finished floor, half clearance.
# Arc extremities and chord positions follow 614119148 and 614119150.
HALLS = (
    ("d08-09", -943.227, -969.185, 262.98, 3.95, 6.86),
    ("d10-11", -994.212, -1011.60, 320.63, 5.82, 6.81),
)
WEST = (
    (-1113.4696, 384.3615),
    (-1108.5, 384.36),
    (-1103.2, 384.355),
    (-1096.59, 384.59),
)

# Keep the installed #40 tree survey available for checking the current game.
NATIVE_TREES = {
    **PLANTS,
    8532: (-1099.46, 406.64),
    4491: (-1091.2, 412.66),
    8447: (-1208.68, 291.5),
    11870: (-1316.1, 381.5),
    4602: (-1034.6, 317.32),
    12192: (-1018, 317.18),
    8739: (-936.8, 271.16),
    4718: (-928.35, 254.12),
    15976: (-1103.26, 380.05),
    602: (-986.1, 259.35),
    12255: (-975.23, 266.45),
    12085: (-1111.6, 531.4),
    12146: (-1043.1, 490.9),
    4441: (-1147, 556.5),
    8585: (-1054.6, 455.2),
    4557: (-1070.98, 444.42),
    12080: (-1092.33, 454.31),
    146: (-1382.4, 9.55),
    221: (-1273.78, 249.6),
    12076: (-1106.9, 295.02),
}

# The survey preview also moves the trees at the changed landings.
# The atlas has no removal flag. Keep two obsolete trunks below the
# closed wing, away from both paths, and out of later root corrections.
RETIRED_TREES = {542: (-1009.0, 307.0), 604: (-1013.0, 307.0)}
TREES = {
    **NATIVE_TREES,
    **parcel.TREES,
    **RETIRED_TREES,
    **lakeside.PIT_TREES,
    12079: (-1082.0, 408.8),
    15980: (-1071.9, 407.9),
    480: (-1037.2, 363.55),
    15983: (-1017.1, 358.5),
    12193: lakeside.WALK_TREE,
    8582: (-1052.18, 341.65),
    12077: (-1075.2, 364.72),
    12141: (-1046.5, 284.0),
    15976: (-1102.05, 381.21),
    8581: (-1037.65, 314.8),
    8533: (-1120.5, 398.5),
}


def walks(*, parcel=False):
    from build import ROOT, read

    paths = read(ROOT, "game/roads/huashan-entries.json")["walksEN"]
    if parcel:
        paths.update(read(ROOT, "game/roads/huashan-parcel.json")["walksEN"])
    return paths


def ramp_width(name):
    if name.endswith(".front"):
        return 3.7
    if ".hall" in name:
        return 1.76
    return 2.45 if name.endswith((".court", ".gate")) else 2.05


def route_walks(head, original, paths):
    grid = bytearray(original)
    west = next(row for row in head["roads"] if row[0] == "hs.link.hs.west")
    west[4] = [[x, -y] for x, y in WEST]
    west[2] = 3.2
    changed = set()
    for key, pts in {**paths, "west": WEST}.items():
        width = 3.2 if key == "west" else ramp_width(key)
        line = [[x, -y] for x, y in pts]
        if key != "west":
            head["roads"].append(["hs.walk." + key, "", width, "footway", line])
        # Include the rounded end cells and inside corners too. Native
        # 0/64 cells under the new walks must be passable in the unloaded
        # routing map as well as the live physics. Keep the ride exclusion.
        cells = {(x, z) for x, z, _ in corridor(line, min(1.18, width * 0.49))}
        for a, b in pairwise(line):
            n = math.ceil(math.dist(a, b) * 5)
            cells.update(
                (
                    round(a[0] + (b[0] - a[0]) * j / n),
                    round(a[1] + (b[1] - a[1]) * j / n),
                )
                for j in range(n + 1)
            )
        for x, z in cells:
            i = (z + 1152) * 3201 + x + 1600
            old = grid[i]
            if not old & 63 or old & 63 > 15:
                grid[i] = (old & 64) | 128 | 15
            if grid[i] != old:
                changed.add(((x + 1600) // 8, (z + 1152) // 8))
    portals(grid, changed)
    return bytes(grid)


def near(x, y, a, b):
    u, v = b[0] - a[0], b[1] - a[1]
    t = min(1, max(0, ((x - a[0]) * u + (y - a[1]) * v) / (u * u + v * v)))
    return math.hypot(x - a[0] - u * t, y - a[1] - v * t), t


def fine_grade(g, bed, paths, site):
    # The native fine field is a half-metre correction to the two-metre
    # height map. Blend within the footprint of each walk. Do not flatten
    # entire lawns or translate the map's existing road and stair ends.
    prior_detail = set(g.fine)
    writes = {}

    def change(x, y, h, amount):
        if amount <= 0:
            return
        i = round((1152 - y) * 2) * 6401 + round((x + 1600) * 2)
        dh = round(100 * (h - g.height(x, -y)) * min(1, amount))
        if abs(dh) and (i not in writes or writes[i][0] < amount):
            writes[i] = (amount, dh)

    streets.grade(g, change)
    parcel.grade(g, change)
    court15.grade(change)
    basement.grade(g, change)
    lake.grade(change)
    # Preserve the uphill approach at entry 6. Even an unchanged fine cell
    # inherits the average of four newly lowered coarse neighbours.
    for ix in range(-2121, -2118):
        for iy in range(911, 920):
            i = (2304 - iy) * 6401 + ix + 3200
            writes[i] = (1, 0)
    for key, pts in paths.items():
        if key.startswith("parcel.") or key in ("d14-16.gate", "d14-16.3", "d15.bay"):
            continue
        if key.endswith((".front", ".court")) or ".hall" in key:
            continue
        length = sum(math.dist(a, b) for a, b in pairwise(pts))
        origin = g.height(pts[0][0], -pts[0][1])
        dest = g.height(pts[-1][0], -pts[-1][1])
        total = 0
        for a, b in pairwise(pts):
            d = math.dist(a, b)
            for j in range(
                math.floor(2 * min(a[0], b[0])) - 6, math.ceil(2 * max(a[0], b[0])) + 7
            ):
                x = j * 0.5
                for k in range(
                    math.floor(2 * min(a[1], b[1])) - 6,
                    math.ceil(2 * max(a[1], b[1])) + 7,
                ):
                    y = k * 0.5
                    gap, t = near(x, y, a, b)
                    if gap > 2.9:
                        continue
                    s = total + d * t
                    h = origin + (dest - origin) * s / length
                    # Short door spurs had a dip at the first grid cell.
                    # Run the grade continuously from the pavement edge to
                    # the lowest saved landing, with a crossfall at the sides.
                    if key in (
                        "d19.4",
                        "d19.5",
                        "d19.6",
                        "d03.2",
                        "d02.1",
                        "d14-16.1",
                        "d05.5",
                    ):
                        inset = 0.64 if key.startswith("d19") else 1.02
                        grade = origin + (dest - origin) * max(
                            0, (s - inset) / (length - inset)
                        )
                        # Project against the complete polyline at bends.
                        best = min(near(x, y, q, r)[0] for q, r in pairwise(pts))
                        if gap <= best + 1e-5:
                            change(
                                x,
                                y,
                                grade,
                                min(
                                    1,
                                    (2.85 - gap) / 1.94,
                                    s / 0.95,
                                    (pts[0][1] - 0.54 - y) / 0.97
                                    if key.startswith("d19.")
                                    else 1,
                                    (length - s + 0.91) / 1.02,
                                ),
                            )
                        continue
                    # Keep existing junctions and their curbs, taper across
                    # the width, and transfer no more than 95 cm of fill.
                    base = g.height(x, -y)
                    change(
                        x,
                        y,
                        max(base - 0.95, min(base + 0.95, h)),
                        min(1, (2.9 - gap) / 1.9, (s - 1.65) / 2, (length - s) / 1.4),
                    )
            total += d
    for _, e, w, cy, floor, half in HALLS:
        for j in range(math.floor(2 * w) - 14, math.ceil(2 * e) + 18):
            x = j * 0.5
            for k in range(round(cy * 2) - 16, round(cy * 2) + 17):
                y = k * 0.5
                depth = max(0, abs(y - cy) - 4.9)
                amount = min(
                    1,
                    (half + 0.78 - abs(y - cy)) / 2,
                    (e + 6.6 - x - depth) / 5.7,
                    (x - w + 5.8 - depth) / 5,
                )
                change(x, y, floor - 0.035, amount)
    # The original bank under No. 9 had a ridge running right across
    # the entrance. Set one uniform fall from the sill to the curb and
    # blend only at the pavement margin, outside the two yellow lines.
    for _, e, _, cy, floor, _ in HALLS:
        length = 18.45 if cy < 300 else 5.46
        fall = 1.605 if cy < 300 else 0.518
        for j in range(math.floor(2 * e), math.ceil(2 * (e + length + 3))):
            x = j * 0.5
            t = max(0, min(1, (x - e - 1.1) / length))
            for k in range(round(cy * 2) - 16, round(cy * 2) + 17):
                y = k * 0.5
                end = (
                    -924.01 - max(0, y - 262.2) * 0.86
                    if cy < 300
                    else -987.60 - max(0, y - 320.5) * 0.56
                )
                amount = min(
                    1,
                    (7.32 - abs(y - cy)) / 1.33,
                    (end + 1.35 - x) / 1.68,
                    (x - e) / 0.85,
                )
                if amount <= 0:
                    continue
                h = floor - 0.035 - fall * t + 0.012 * (y - cy) * t
                i = round((1152 - y) * 2) * 6401 + round((x + 1600) * 2)
                before = writes.get(i, (0, 0))[1]
                writes[i] = (
                    1,
                    round(before * (1 - amount) + (h - g.height(x, -y)) * 100 * amount),
                )
    from road_preview import _read

    lakeside.grade(g, writes)
    lake.lower_verge(g, writes)
    upper_cells = streets.upper_grade(g, writes)
    reserved = set()
    for ref in site.world["atlas"]["layers"]:
        hdr, _ = _read(site, ref)
        for pl in hdr.get("placements", []):
            reserved.update(r[0] for r in pl.get("grid", []))
    n = 1601 * 993
    raw = _read(site, site.world["atlas"]["contact"])[1]
    gaps = raw[2 * n + (n + 7) // 8 :][: 1600 * 992 // 8]

    def xyz(i):
        row, col = divmod(i, 6401)
        return col * 0.5 - 1600, row * 0.5 - 1152

    targets = {i: g.height(*xyz(i)) + dh * 0.01 for i, (_, dh) in writes.items()}

    def blocked(k):
        return k in reserved or g.wet[k // 8] & (1 << (k % 8))

    for i, (_, dh) in writes.items():
        row, col = divmod(i, 6401)
        if row % 4 or col % 4:
            continue
        k = row // 4 * 1601 + col // 4
        if blocked(k):
            continue
        saved = g.bed[k][1] if k in g.bed else g.grid[k]
        g.grid[k] += dh
        if saved == g.grid[k]:
            g.bed.pop(k, None)
        else:
            g.bed[k] = [k, saved, g.grid[k]]
    bed["grid"] = sorted(g.bed.values())
    for i, h in targets.items():
        row, col = divmod(i, 6401)
        if not row % 4 and not col % 4:
            continue
        if blocked((row + 2) // 4 * 1601 + (col + 2) // 4):
            continue
        cells = [
            (u, v)
            for u in range((col - 1) // 4, col // 4 + 1)
            for v in range((row - 1) // 4, row // 4 + 1)
        ]
        if any(
            gaps[(v * 1600 + u) // 8] & (1 << (u % 8))
            or any(1601 * v + u + k in reserved for k in (0, 1, 1601, 1602))
            for u, v in cells
        ):
            continue
        value = g.fine.get(i, 0) + round((h - g.height(*xyz(i))) * 100)
        if abs(value) > 250:
            continue
        # A centimetre of interpolation error on new terrain is well
        # below the paving lift. Keep measured detail and all stair beds.
        if not value or (
            abs(value) == 1
            and i not in prior_detail
            and not (-989 < xyz(i)[0] < -985 and -311 < xyz(i)[1] < -299)
        ):
            g.fine.pop(i, None)
        else:
            g.fine[i] = value
    if len(g.fine) > 50000:
        raise ValueError("华山步道超过地形细分预算")
    bed["refine"] = [[i, h] for i, h in sorted(g.fine.items()) if h]
    return {i for i in upper_cells if not blocked(i)}


def tree_positions(site, placements, ground, bed):
    from road_preview import _read

    shape, data = _read(site, site.world["atlas"]["contact"])
    height_edits = {i: new for i, old, new in bed["roots"]}
    n = shape["trees"]
    offset = len(data) - 18 * sum(p[3] for p in shape["pages"]) - 12 * n
    for pl in placements.values():
        pl["trees"] = [row for row in pl["trees"] if row[0] not in TREES]
    for i, (x, y) in TREES.items():

        def source(col, i=i):
            j = offset + 2 * n * col + i
            return ((data[j] + 256 * data[j + n] + 32768) % 65536 - 32768) * (
                1 if col == 1 else 10
            )

        # Atlas placement permits up to 40 m of travel on each axis.
        # Use the actual source height after applying the roadbed patch.
        source_y = height_edits.get(i, source(1))
        target_y = (
            source_y - 3990 if i in RETIRED_TREES else round(100 * ground.height(x, -y))
        )
        name = region(x, y)
        if i in PLANTS:
            name = "hstrack" if x < -1400 else "hsactivity"
        placements[name]["trees"].append(
            [
                i,
                source(0),
                source_y,
                source(2),
                round(x * 100),
                target_y,
                round(-y * 100),
            ]
        )
    for pl in placements.values():
        pl["trees"].sort()


def region(x, y):
    if y < 110:
        return "hssouth"
    if y > 460:
        return "hsnorth"
    if y > 395:
        return "hsyard"
    if x < -1190:
        return "hsporch"
    return "hslane" if x < -1044 else "hscourts"


def open_arc(placement):
    # Two portals for each ring. The original R74 wall and window solids
    # cover both, even though the upper model already has open corridors.
    # Restore the solid returns with boxes along the portal jambs below.
    cuts = {
        "wall-ground.-30.-9": (16, [(4, 4)]),
        "wall-ground.-31.-9": (36, [(4, 4)]),
        "wall-ground.-32.-10": (226, [(6, 3)]),
        "wall-ground.-32.-11": (16, [(0, 2), (15, 1)]),
        "wall-walls.-30.-9": (178, [(4, 4), (12, 4), (36, 4)]),
        "wall-walls.-31.-9": (
            291,
            [(4, 4), (11, 3), (28, 2), (40, 3), (57, 1), (93, 1), (185, 1)],
        ),
        "wall-walls.-32.-10": (
            267,
            [(112, 1), (118, 2), (132, 2), (256, 2), (259, 2), (265, 2)],
        ),
        "wall-walls.-32.-11": (
            245,
            [(5, 1), (25, 2), (79, 2), (123, 2), (133, 2), (183, 2)],
        ),
    }
    for key, (size, spans) in cuts.items():
        tag = "surface." + key
        item = next((r for r in placement["physical"] if r["id"] == tag), None)
        if item is None:
            item = {"id": tag, "faces": size, "drop": []}
            placement["physical"].append(item)
        if item["faces"] != size:
            raise ValueError("华山门厅碰撞分片已变")
        item["drop"] = sorted(item["drop"] + [list(s) for s in spans])


def walk_meshes(meshes, paths):
    # The input is the path centre. The physical material ends at the near
    # curb, not the middle of the driving lane. Mirror it at each stair toe.
    setback = {
        "west": 3.05,
        "d02.1": 1.48,
        "d03.1": 1.0,
        "d03.2": 1.4,
        "d07.3": 2.03,
        "d14-16.3": 1.94,
        "d14-16.5": 2.41,
        "d14-16.8": 2.4,
        "d14-16.gate": 2.1,
        "d17-18.5": 2.37,
    }
    for name, points in {**paths, "west": WEST}.items():
        if name.startswith("parcel.") or name in ("d14-16.gate", "d14-16.3", "d15.bay"):
            continue
        if name.endswith(".front") or ".hall" in name:
            continue
        if name in ("d10-11.court", "d10-11.3", "d10-11.4"):
            continue
        line = [(x, -y) for x, y in points]
        m = meshes[region(*points[-1])]
        half = 1.6 if name == "west" else ramp_width(name) * 0.5
        normals = joins(line, half)
        trim = setback.get(name, 1.42 if name.startswith(("d05", "d07")) else 0.64)
        if name in ("d21.2", "d22.2"):
            trim = 0.71
        for i, (a, b) in enumerate(pairwise(line)):
            d = math.dist(a, b)
            ends = normals[i : i + 2]
            start = trim if i == 0 else 0
            end = (
                0.1
                if i == len(line) - 2 and name.endswith(".court")
                else -0.17
                if i == len(line) - 2
                else 0
            )
            for l, r, color, side in [
                (-half, -half + 0.13, "ac9683", -1),
                (-half + 0.13, -half + 0.25, "a66854", 0),
                (-half + 0.25, half - 0.25, "d0c1ad", 0),
                (half - 0.25, half - 0.13, "a66854", 0),
                (half - 0.13, half, "ac9683", 1),
            ]:
                m.band(
                    a,
                    b,
                    l,
                    r,
                    tint(color),
                    ends=ends,
                    step=0.48,
                    skirt=side,
                    lift=0.078,
                    start=start,
                    end=end,
                )
            for s in range(math.ceil(start + 0.2), math.floor(d - end)):
                m.band(
                    a,
                    b,
                    -half + 0.25,
                    half - 0.25,
                    tint("ae9a86"),
                    ends=ends,
                    step=0.35,
                    lift=0.086,
                    start=s - 0.013,
                    end=d - s - 0.013,
                )


def paved(mesh, x0, x1, low, high, origin, colors, step=0.5):
    # Longitudinal bands repeated at the same phase across sloped parcels.
    # Every band references the same ground evaluator as the walk collision.
    count = math.ceil((x1 - x0) / step)
    dx = (x1 - x0) / count
    for i in range(count):
        x = x0 + dx * i
        a, b = low(x), high(x)
        c, d = low(x + dx), high(x + dx)
        if min(b - a, d - c) < 0.02:
            continue
        n = math.ceil(max(b - a, d - c) / step)
        index = len(mesh.points)
        for j in range(n + 1):
            for u, y in ((x, a + (b - a) * j / n), (x + dx, c + (d - c) * j / n)):
                mesh.points.append((u, mesh.height(u, -y) + 0.093, -y))
                mesh.colors.extend(tint(colors[(i // 3 + j // 3) % len(colors)]))
            if j:
                k = index + j * 2
                mesh.indices.extend([k - 2, k - 1, k, k, k - 1, k + 1])


def square(mesh, x0, x1, low, high, cy, interval):
    paved(mesh, x0, x1, low, high, cy, ("c5c1bc", "c9c5bf", "c7c3bc"))
    for i in range(1, math.ceil((x1 - x0) / interval)):
        x = x0 + i * interval
        if x + 0.17 >= x1:
            continue
        mesh.band(
            (x, -low(x)),
            (x, -high(x)),
            -0.074,
            0.074,
            tint("b17c73"),
            lift=0.107,
            step=0.32,
        )
    for i in range(-4, 5):
        y = cy + i * interval
        a, b = x0, x1
        while a < b and not low(a) + 0.1 < y < high(a) - 0.1:
            a += 0.14
        while b > a and not low(b) + 0.1 < y < high(b) - 0.1:
            b -= 0.14
        if b - a > 0.45:
            mesh.band(
                (a, -y), (b, -y), -0.075, 0.075, tint("b17c73"), lift=0.109, step=0.32
            )


def squares(meshes):
    court = meshes["hscourts"]
    # Chords from the cadastral outline; the outer end follows the near
    # edge of the asphalt rather than an axis-aligned rectangular slab.
    square(court, -946.42, -931.8, lambda x: 256.1, lambda x: 269.53, 263, 2.75)
    square(
        court,
        -931.8,
        -921.1,
        lambda x: 256.1,
        lambda x: min(269.53, 262.05 + (-921.1 - x) * 1.10),
        263,
        2.75,
    )
    square(
        court,
        -999.97,
        -987.2,
        lambda x: 313.53,
        lambda x: min(326.94, 320.54 + (-987.2 - x) * 1.72),
        320.65,
        2.76,
    )
    paved(
        court,
        -987.2,
        -985.6,
        lambda x: 313.53,
        lambda x: 320.54 + (-987.2 - x) * 1.72,
        320.65,
        ("d1c9bd", "ccc5b9"),
    )
    for x, y, end in [(-943, 263, -923.1), (-994, 320.65, -988.5)]:
        for side in (1, -1):
            v = y + 1.95 * side
            court.band(
                (x, -v), (end, -v), -0.055, 0.055, tint("d3a244"), lift=0.12, step=0.35
            )
    # Thin ceramic joints. Keep the painted bands above them and use the
    # identical height function for the paving, joints and lane margins.
    joints = meshes["hslane"]

    def seam(a, b):
        if math.dist(a, b) > 0.15:
            joints.band(a, b, -0.006, 0.006, tint("918d88"), step=0.45, lift=0.100)

    for front, back, low, high, limit, slope in [
        (-943.3, -921.1, 256.1, 269.53, 262.05, 1.10),
        (-994.3, -987.2, 313.53, 326.94, 320.54, 1.72),
    ]:
        for i in range(1, math.ceil((back - front) / 0.308)):
            x = front + i * 0.308
            seam((x, -low), (x, -min(high, limit + (back - x) * slope)))
        for i in range(1, math.ceil((high - low) / 0.308)):
            y = low + i * 0.308
            seam((front, -y), (back - max(0, y - limit) / slope, -y))


def settle_grass(site, placements, g, paths, fit, bed):
    # Contact and rendered turf are independent in the native map. Update
    # the archived grass corners in the local edit masks, at all LODs.
    cells = defaultdict(list)

    def add(a, b, r):
        for x in range(
            math.floor((min(a[0], b[0]) - r) / 8),
            math.floor((max(a[0], b[0]) + r) / 8) + 1,
        ):
            for y in range(
                math.floor((min(a[1], b[1]) - r) / 8),
                math.floor((max(a[1], b[1]) + r) / 8) + 1,
            ):
                cells[x, y].append((a, b, r))

    for name, line in paths.items():
        for a, b in pairwise(line):
            add(a, b, ramp_width(name) / 2 + 1.7)
    # A coarse turf facet can chord straight across a steep slope even
    # when every corner is buried. Include the adjacent row of corners
    # where the original 3-6 m panels cross a new grade break.
    banks = [
        # Pull the baked hillside back to the rear of the upper walk.
        ((-1015, 416.1), (-1005, 414.6), 3.25, .46),
        ((-1001, 341.5), (-997, 337.0), 3.3, .52),
        # The old triangles span the joint between the upper bike strip
        # and No. 12. Keep their high corners below the fitted turf.
        ((-1008.1, 362.4), (-1007.5, 365.6), 1.5, .55),
        ((-1025, 351), (-1009, 351), 10.1, 1.0),
        ((-1074, 362), (-1030, 362), 5.25, .65),
        ((-1051, 344), (-1030, 344), 21.5, 0.66),
        ((-1042, 305), (-1023, 305), 15.5, 0.68),
        *((a, b, 5.2, 0.5) for a, b in pairwise(streets.SHORE)),
        *((a, b, 6, 0.36) for a, b in pairwise(streets.MAIN)),
        ((-1075, 354.4), (-1068, 348.2), 3.5, 0.73),
        ((-1038, 303), (-1038, 314), 2.7, 0.68),
        ((-1033, 291), (-980, 291), 11.6, 1.17),
        ((-998, 278), (-981, 278), 7.4, 1.38),
        ((-985, 291), (-972, 295), 7.6, 1.36),
        ((-977, 285), (-946, 285), 4.5, 1.38),
        ((-988, 296), (-987, 309), 5.8, 0.85),
        ((-972, 191), (-951, 191), 6.0, 0.43),
        ((-974, 200), (-951, 200), 5.2, 0.34),
        ((-1000, 178), (-991, 178), 4.4, 0.44),
        ((-1091, 454), (-1066, 455), 12.5, 0.84),
        ((-1078, 444), (-1059, 440), 9.8, 0.82),
        ((-1058.1, 435.6), (-1050.3, 437.1), 3.65, 1.68),
        ((-1101, 384), (-1096, 385), 5.5, 0.69),
        ((-1157, 309), (-1147, 310), 5.4, 0.65),
        ((-1112, 285), (-1101, 298), 5.6, 0.96),
        ((-1042, 320.6), (-1027, 320.6), 5.5, 0.62),
        ((-1094, 511), (-1098, 529), 5.9, 0.98),
        ((-1098, 529), (-1127, 530), 5.6, 0.89),
        ((-1095, 498), (-1112, 497), 4.8, 0.47),
        ((-1083, 441), (-1071, 455), 5.5, 0.52),
        ((-1280, 381), (-1273, 387), 4.5, 0.44),
        ((-1037, 493), (-1050, 482), 4.5, 0.38),
        ((-1023, 477), (-1033, 461), 4.7, 0.34),
        ((-1024, 293), (-1024, 298), 5.4, 0.8),
        ((-1245, 167), (-1240, 167), 4.6, 0.38),
        ((-1431, 131), (-1432, 134), 3.6, 0.68),
    ]
    for a, b, r, _ in banks:
        add(a, b, r)
    for a, b, r in [
        ((-1032, 320.6), (-1012, 320.6), 5.3),
        ((-943, 263), (-927, 263), 8.5),
        ((-996, 320.6), (-987.6, 320.6), 8.3),
        ((-1102, 425), (-1098, 441), 11),
        ((-1112, 410), (-1083, 434), 5.2),
        *((a[:2], b[:2], 7.2) for a, b in pairwise(lake.LANE)),
        ((-1090, 433), (-1105, 451), 6),
        ((-1050, 262), (-999, 262), 2.9),
        ((-1096, 384), (-1115, 384), 3.35),
        ((-1080, 438), (-1066, 436), 3.6),
    ]:
        add(a, b, r)
    fitted = {
        (r["page"], r["chunk"], q[0]): q
        for r in fit["display"]
        for q in r.get("move", [])
    }
    old = defaultdict(list)
    for r in bed["render"]:
        old[r["page"], r["chunk"]].append(r)
    for p in placements.values():
        for m in p["render"]:
            old[m["page"], m["chunk"]].append(m)

    def clearance(x, y):
        if lake.inside(x, y):
            return 1.12
        return max(
            (
                gap
                for a, b, r, gap in banks
                if min(a[0], b[0]) - r < x < max(a[0], b[0]) + r
                and near(x, y, a, b)[0] < r
            ),
            default=0.21,
        )

    def match(x, y):
        return any(
            near(x, y, a, b)[0] <= r
            for a, b, r in cells.get((math.floor(x / 8), math.floor(y / 8)), ())
        )

    for row in site.world["atlas"]["pages"]:
        if (
            row[4] > -915
            or row[7] < -1436
            or row[6] > 15
            or row[9] < -570
            or row[5] > 14
            or row[8] < -9
        ):
            continue
        if not any(
            row[4] - 8 < 8 * u <= row[7] and -row[9] - 8 < 8 * v <= -row[6]
            for u, v in cells
        ):
            continue
        chunks, data = _page(site, row)
        offset = first = 0
        for j, (n, x, h, z, step, tex) in enumerate(chunks):
            ink = offset + 18 * n
            records = old.get((row[11], j), [])
            start = offset
            offset = ink + (4 if tex < 2 else 9) * n
            base = first
            first += n
            if tex >= 2:
                continue
            edits = [{k: (a, b) for k, a, b in m["lower"]} for m in records] or [{}]
            drop = {
                i
                for m in records
                for a, count in m.get("drop", [])
                for i in range(a, a + count)
            }
            changed = False
            for i, key in enumerate(data[ink + 3 * n : ink + 4 * n]):
                if key != 4 or i in drop:
                    continue
                xs = _axis(data, start, n, i, x, step, 0)
                zs = _axis(data, start, n, i, z, step, 2)
                if not any(
                    (math.floor(u / 8), math.floor(-v / 8)) in cells
                    for u, v in zip(xs, zs)
                ):
                    continue
                ys = _axis(data, start, n, i, 0, 1, 1)
                for k, (u, v, orig) in enumerate(zip(xs, zs, ys)):
                    if not match(u, -v):
                        continue
                    ix = i * 3 + k
                    m = next(
                        (m for m in edits if any(i * 3 + d in m for d in range(3))),
                        edits[0],
                    )
                    value = round((g.height(u, v) - clearance(u, -v) - h) / step)
                    slot = fitted.get((row[11], j, ix * 3 + 1))
                    if slot is not None:
                        # Site fitting runs after the placement edit. Preserve
                        # its expected input and adjust only the final height.
                        if -32768 < value < slot[2] and value != slot[1]:
                            slot[2] = value
                        continue
                    if -32768 < value < m.get(ix, (orig, orig))[1]:
                        m[ix] = orig, value
                        changed = True
            if changed:
                if not records:
                    records = [
                        {
                            "page": row[11],
                            "chunk": j,
                            "fragment": base,
                            "faces": n,
                            "drop": [],
                            "lower": [],
                        }
                    ]
                    placements[region(sum(xs) / 3, -sum(zs) / 3)]["render"].extend(
                        records
                    )
                for r, e in zip(records, edits):
                    r["lower"] = [[k, *e[k]] for k in sorted(e)]


def halls(court, world):
    """Pair the outer portal with a reception desk and two wing passages.
    Dimensions come from each ring's own chords. No staircase is generated.
    """
    for number, e, w, y, h, r in HALLS:
        length = e - w
        deep = length - 1.6
        brick = "b46858"
        plaster = "f1eee6"
        inside = "d9d8d2"
        frame = "dfe3df"

        def p(d, v, z, e=e, y=y, h=h):
            return e - d, y + v, h + z

        def box(d, v, z, l, b, t, colour, solid=False):
            court.box(p(d, v, z), (l, b, t), colour)
            if solid:
                court.barriers.append((p(d, v, z), (l, b, t), 0))

        def beam(a, b, width, height, colour):
            court.beam(p(*a), p(*b), width, height, colour)

        # Full floor, shallow porch, covered gallery and courtyard return.
        # The footprint below the first floor is bounded by the original ring.
        # Follow the semicircular sill of 12/13. The apron, door mat
        # and hall use a single level walking surface, including the arc.
        sill = [
            (
                0.21 - 1.43 * math.cos(i * math.pi / 16),
                2.87 * math.sin(i * math.pi / 16),
            )
            for i in range(-5, 6)
        ]
        outline = sill + [
            (1.95, 5.02),
            (4.15, 6.45),
            (deep - 2.2, 6.45),
            (deep, 4.13),
            (length + 0.12, 2.05),
            (length + 0.12, -2.05),
            (deep, -4.13),
            (deep - 2.2, -6.45),
            (4.15, -6.45),
            (1.95, -5.02),
        ]
        for z, col in ((0.092, "d7cfc2"), (2.805, "e6e3da")):
            ring = [p(d, v, z) for d, v in outline]
            court.mesh(
                ring,
                [list(range(len(ring))) if z < 1 else list(reversed(range(len(ring))))],
                col,
            )
        floor = [p(d, v, 0.092) for d, v in outline]
        court.steps.extend((floor[0], a, b) for a, b in pairwise(floor[1:]))
        for a, b in pairwise(outline + [outline[0]]):
            beam((*a, -0.012), (*b, -0.012), 0.075, 0.20, "934d3d")
            beam((*a, 2.878), (*b, 2.878), 0.15, 0.19, plaster)
        for a, b in pairwise(sill):
            beam((*a, 0.094), (*b, 0.094), 0.113, 0.012, "b67b65")
        for v in range(-5, 6):
            beam((2.6, v, 0.094), (deep - 1.8, v, 0.094), 0.011, 0.004, "b3a998")
        for d in range(2, int(deep)):
            span = min(5.4, 3.8 + min(d - 2, deep - d) * 0.6)
            beam((d, -span, 0.094), (d, span, 0.094), 0.011, 0.004, "bbb1a1")
        # Red masonry wrap, recessed two-leaf glass doorway, transom
        # and contrasting column bases, following the original 12/13 lobby.
        for sign in (-1, 1):
            side = [(0.67, 2.03), (0.75, 2.69), (1.55, 4.13), (2.7, 5.30), (4.6, 6.48)]
            for (a, b), (c, d) in pairwise(side):
                beam((a, b * sign, 1.438), (c, d * sign, 1.438), 0.25, 2.70, brick)
                beam((a, b * sign, 0.204), (c, d * sign, 0.204), 0.27, 0.21, "a6a4a0")
                beam((a, b * sign, 2.66), (c, d * sign, 2.66), 0.28, 0.07, "d39680")
                yaw = math.atan2(sign * (d - b), a - c)
                court.barriers.append(
                    (
                        p((a + c) / 2, sign * (b + d) / 2, 1.44),
                        (0.04 + math.hypot(c - a, d - b), 0.23, 2.68),
                        yaw,
                    )
                )
            court.cylinder(p(0.23, sign * 2.73, 1.42), 0.247, 2.86, plaster, 12)
            court.cylinder(p(0.23, sign * 2.73, 0.19), 0.26, 0.3, "b3b8bb", 12)
            box(0.67, 1.477 * sign, 1.15, 0.09, 1.04, 2.15, "a1b3b5", True)
            box(0.607, 1.477 * sign, 0.465, 0.087, 1.04, 0.764, frame)
            box(0.597, 1.477 * sign, 1.513, 0.073, 0.04, 1.355, frame)
            box(0.593, 1.477 * sign, 0.86, 0.083, 1.04, 0.042, frame)
            box(0.606, 1.477 * sign, 1.59, 0.085, 1.04, 0.046, plaster)
            for v in (0.95, 2):
                box(0.58, v * sign, 1.315, 0.13, 0.085, 2.47, plaster)
            box(0.55, sign * 1.04, 1.29, 0.067, 0.045, 0.49, "785e3e")
            box(0.48, sign * 2.247, 1.46, 0.068, 0.196, 1.3, "865535")
            # Door leaves folded against the jambs, with a clear central opening.
            box(1.14, sign * 0.968, 1.196, 0.98, 0.034, 2.12, "99aeb3")
            for z in (0.16, 1.14, 2.22):
                box(1.14, sign * 0.968, z, 1.04, 0.063, 0.065, frame)
            box(1.63, sign * 0.968, 1.19, 0.06, 0.065, 2.16, plaster)
            for d in (4.1, deep - 1.5):
                court.cylinder(p(d, sign * 3.18, 1.45), 0.187, 2.76, plaster, 10)
                court.cylinder(p(d, sign * 3.18, 1.38), 0.193, 0.179, "9e3b3d", 10)
            # Walls that stretched across the doorway are replaced only at
            # the returns. Upper-level barriers still follow the ring.
            box(length - 0.24, sign * 3.26, 1.45, 0.24, 2.1, 2.72, brick, True)
            box(length - 0.28, sign * 2.19, 1.49, 0.36, 0.23, 2.80, plaster, True)
            for depth in range(5, int(deep) - 1, 4):
                box(depth, sign * (r - 0.47), 1.19, 0.99, 0.126, 2.24, "ccc5b9")
                for delta in (-0.52, 0.52):
                    box(
                        depth + delta,
                        sign * (r - 0.55),
                        1.19,
                        0.055,
                        0.095,
                        2.22,
                        frame,
                    )
                box(depth, sign * (r - 0.56), 2.31, 1.10, 0.11, 0.082, frame)
                box(depth + 0.36, sign * (r - 0.57), 1.14, 0.051, 0.12, 0.19, "534f47")
                box(depth, sign * (r - 0.57), 2.54, 0.33, 0.042, 0.124, "41464b")
        box(0.67, 0, 2.60, 0.29, 4.2, 0.4, brick)
        box(0.58, 0, 2.342, 0.104, 4.08, 0.23, "788e94")
        for v in (-2, -1.5, -1, 0, 1, 1.5, 2):
            box(0.5, v, 2.344, 0.046, 0.05, 0.25, plaster)
        for z in (2.213, 2.46):
            box(0.51, 0, z, 0.082, 4.15, 0.048, plaster)
        box(0.494, 0, 2.60, 0.04, 0.87, 0.118, "28537a")
        box(0.49, 0, 0.106, 1.14, 1.68, 0.018, "942a30")
        # Windowed security station occupies the centre only. Both passages
        # remain wide enough to take the turn from the entrance.
        box(9.51, 0, 1.435, 3.30, 5.32, 2.71, inside, True)
        box(7.61, 0.98, 0.55, 0.63, 2.12, 0.88, "eee6d8", True)
        for z in (0.17, 0.9):
            box(7.59, 0.98, z, 0.72, 2.2, 0.098, "286c51")
        for sign in (-1, 1):
            box(7.811, sign * 1.14, 1.685, 0.08, 1.72, 1.065, "94aab0")
            for j in (-0.88, -0.35, 0.35, 0.88):
                box(7.753, sign * 1.14 + j, 1.685, 0.05, 0.045, 1.106, plaster)
            for z in (1.15, 1.92, 2.22):
                box(7.747, sign * 1.14, z, 0.05, 1.81, 0.052, plaster)
            for j in (-0.58, 0, 0.58):
                box(7.744, sign * 1.14 + j, 1.73, 0.04, 0.4, 0.07, "a95547")
        # Concrete pier and notice panel between the reception windows.
        box(7.63, -0.22, 1.45, 0.39, 0.48, 2.71, "cfcec6", True)
        box(7.407, -0.22, 1.49, 0.073, 0.267, 0.316, "983433")
        box(7.69, -1.25, 2.44, 0.15, 0.75, 0.44, "32373b")
        box(7.64, -2.055, 1.43, 0.08, 0.31, 1.24, "366452")
        box(7.59, -2.055, 1.43, 0.032, 0.25, 1.17, "f2efe2")
        for side in (-1, 1):
            box(7.687, 2.47 * side, 1.45, 0.13, 0.24, 0.365, "31507b")
            box(7.687, 2.47 * side, 1.78, 0.13, 0.24, 0.292, "9a352e")
            box(6.014, side * 3.15, 2.555, 0.058, 1.62, 0.093, "abaea9")
            box(6.014, side * 3.15, 2.505, 0.055, 1.54, 0.02, "fffdf8")
        for d in (2.57, 6, 11.94):
            box(d, 0, 2.731, 0.19, 11.24, 0.187, "d1d0cc")
            for v in (-3.44, 0, 3.44):
                box(d - 0.52, v, 2.744, 0.19, 1.29, 0.061, "fff6d7")
        # Recessed return jambs and screened transom for the courtyard passage.
        for side in (-1, 1):
            box(length - 0.42, side * 2.13, 1.49, 0.13, 0.13, 2.78, frame)
        box(length - 0.24, 0, 2.59, 0.26, 4.48, 0.41, brick)
        # The circulating gallery has a brick room immediately above
        # the doorway. Keep the higher balconies and open light well.
        box(0.79, 0, 4.59, 0.18, 5.58, 2.81, brick)
        for sign in (-1, 1):
            beam(
                (0.78, 2.71 * sign, 4.59), (2.42, 4.95 * sign, 4.59), 0.22, 2.81, brick
            )
        # Back of reception faces the court, leaving both galleries open.
        box(11.24, 0, 1.61, 0.12, 3.98, 1.52, "708990")
        for v in (-2, -1, 0, 1, 2):
            box(11.32, v, 1.61, 0.06, 0.052, 1.59, frame)
        for z in (0.84, 1.94, 2.38):
            box(11.32, 0, z, 0.06, 4.09, 0.051, frame)
        for v in (-1.38, 1.38):
            box(0.673, v, 4.68, 0.088, 1.42, 1.57, "708891")
            for j in (-0.735, 0, 0.735):
                box(0.600, v + j, 4.68, 0.08, 0.053, 1.63, frame)
            for z in (3.89, 5.075, 5.47):
                box(0.59, v, z, 0.08, 1.50, 0.055, frame)
            for h0 in (3.15, 6.3, 9.45, 12.6):
                court.cylinder(p(0.31, v * 1.97, h0 + 1.50), 0.18, 3.17, plaster, 10)
        # Add map travel anchors at the two new lobbies for direct checking.
        key = "campus.hs." + number + ".lobby"
        x = e - 3.76
        entity = {
            "id": key,
            "name": "华山 "
            + ("8、9" if number == "d08-09" else "10、11")
            + " 栋圆廊门厅",
            "p": [x, h + 0.11, -y],
            "tags": ["campus", "entry", "district.huashan"],
            "anchor": {"target": [x - 5, h + 1.6, -y], "travel": True},
        }
        world["index"][key] = {
            "pack": "campus.hsroads",
            "file": "tools/gamekit/huashan_entries.py",
            "pointer": f"/entities/{len(world['entities'])}",
        }
        world["entities"].append(entity)


def replace_balustrade(doc, chunks):
    """The original outdoor gallery now meets rooms over the portal.
    Remove the short old rail which ran through each new window bay.
    """
    import struct

    delta = 0
    for index in (1, 2, 3):
        _, east, _, cy, h, _ = HALLS[0 if index < 3 else 1]
        j = index * 4
        verts = list(struct.iter_unpack("<3f", chunks[j]))
        indices = chunks[j + 3]
        new = bytearray()
        for offset, (a, b, c) in enumerate(struct.iter_unpack("<3H", indices)):
            if all(
                east - 1.1 < x < east + 0.35
                and h + 3.18 < z < h + 4.36
                and abs(y + cy) < 3.12
                for x, z, y in (verts[a], verts[b], verts[c])
            ):
                continue
            new.extend(indices[6 * offset : 6 * offset + 6])
        chunks[j + 3] = new
        delta += (len(new) - len(indices)) // 6
        doc["accessors"][j + 3]["count"] = len(new) // 2
        doc["nodes"][index]["extras"]["sourceSpans"][0][1] = len(new) // 6
    return delta
