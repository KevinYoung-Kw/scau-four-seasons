# SPDX-License-Identifier: MIT
"""Local replacement of two road strips in the native campus.hsroads layer."""

import gzip
import json
import math
import struct
from itertools import pairwise

import huashan_bank as bank
import huashan_basement as basement
import huashan_bend as bend
import huashan_court as court15
import huashan_entries as entries
import huashan_lake as lake
import huashan_lakeside as lakeside
import huashan_landmarks as landmarks
import huashan_lowerdoors as lowerdoors
import huashan_nine as nine
import huashan_parcel as parcel
import huashan_spur as spur
import huashan_streets as streets
import huashan_upper as upper
import huashan_xiyuan as xiyuan
import truck_ride
from huashan import Ground, corridor, portals
from huashan_pages import _axis, _page, _step_pages
from huashan_scene import Scene
from huashan_streets import INNER, OUTER
from road_mesh import Surface
from road_preview import _filename, _json, _read, finish
from runtime import Release, regular, sha

# Runs are half-open triangle indices in primitive 0, including its trim and
# paint. Hash the inputs, as the mesh builder splits strips across two assets.
CUT = {
    "hslane": ("da1341025afd989ab4a7a7a40037d1db8caecb67448c4fb0b802c549365e94ce", []),
    "hsnorth": ("c50a61bebc61eca742db0a49a81b84a1b3e2bb2d9ac52a53159bf8500e0e0851", []),
    "hssouth": ("acb58cdd4e4a73063505bc8f9acf3c1f5198b7d053abc079b10f1c0c8968f828", []),
    "hsporch": ("dcc28f1cb02bcc581aa9b22f2baa43d0181e9da378e201f4671dda1ef46ccc18", []),
    "hscourts": (
        "6aa50be5e7849d9cad7de3eb68b7456eceb89d48d4991116fe5686b9baa676ff",
        [(4501, 9268), (11572, 13429), (22347, 22417), (22644, 22720), (22790, 24396)],
    ),
    "hsyard": (
        "1b91786b9ba8809571adc30a75096ba247962f00b77b2ca546e24a517f7a1521",
        [
            (0, 3556),
            (3956, 6004),  # lake ramp between the south apron and the fork
            (9514, 10199),
            (10916, 14334),
            (14479, 14570),
            (14953, 15135),
            (15373, 15409),
            (15557, 15623),
            (15857, 15963),
            (16461, 16691),
            (17418, 17628),
            (17698, 17768),
        ],
    ),
}
HS = "68bfcfd7d15c710c8aaf758107d911cef3de0ac6213ca6aa7b4817ca44a29591"
NAV = "82b5baae068484fa0379046fbc31004671e9a8af12ff1f4c9085e2100bf34a1b"
OUT, IN, LINK = "613986269.0", "1062376768.0", "1062376772.0"


def check():
    truck_ride.check()
    if len(OUTER) != len(INNER) or any(
        not 4.1 <= math.dist(a, b) < 7.1 for a, b in zip(OUTER, INNER)
    ):
        raise ValueError("华山东门车道间距异常")
    for line in (OUTER, INNER):
        if any(math.dist(a, b) < 2 for a, b in pairwise(line)):
            raise ValueError("华山东门断面重合")


def routing(head, data):
    rows = {r[0]: r for r in head["roads"]}
    cost, changed = bytearray(data), set()

    def write(x, z, value):
        u, v = x + 1600, z + 1152
        i = v * 3201 + u
        old = cost[i]
        if old < 64 and old and (value != 36 or old in (10, 12)):
            cost[i] = value
            changed.add((u // 8, v // 8))

    branch = rows["613986273.0"][4]
    for line in (branch[1:-1], rows[OUT][4][9:], rows[IN][4][:8], rows[LINK][4]):
        for x, z, _ in corridor(line, 2.43):
            write(x, z, 36)
    rows[OUT][4] = rows[OUT][4][:9] + OUTER
    rows[IN][4] = INNER[::-1] + rows[IN][4][8:]
    rows[LINK][4] = [OUTER[9], INNER[9]]
    rows["hs.link.hs.front"][4] = [INNER[2], (-1008, -385)]
    branch[1:-1] = [(x, -y) for x, y, *_ in lake.LANE]
    for line in (branch[1:-1], OUTER, INNER, rows[LINK][4]):
        for x, z, _ in corridor(line, 2.15):
            write(x, z, 10)
    # Reconnect the former steep-slope cells under the new lake lane
    # in the unloaded map too. Retain the original vehicle restrictions.
    for x, z, _ in corridor(branch[1:-1], 2.0):
        i = (z + 1152) * 3201 + x + 1600
        if cost[i] == 64 and -1111 <= x <= -1097 and -414 <= z <= -404:
            cost[i] = 64 | 128 | 17
            changed.add(((x + 1600) // 8, (z + 1152) // 8))
    streets.navigation(rows, [lerp(a, b, 0.5) for a, b in zip(OUTER, INNER)], write)
    bank.routing(rows, write)
    # Replace the former diagonal footway without changing graph endpoints.
    path = rows["hs.link.d10-11.2"]
    for x, z, _ in corridor(path[4], 1.1):
        i = (z + 1152) * 3201 + x + 1600
        if cost[i] == 143:
            cost[i] = 36
            changed.add(((x + 1600) // 8, (z + 1152) // 8))
    path[4] = lakeside.stair_route(path[4])
    path[2] = lakeside.CLEAR
    for x, z, _ in corridor(path[4], lakeside.CLEAR / 2):
        i = (z + 1152) * 3201 + x + 1600
        if cost[i] & 63 not in range(1, 15):
            cost[i] = (cost[i] & 64) | 143
            changed.add(((x + 1600) // 8, (z + 1152) // 8))
    portals(cost, changed)
    return bytes(cost)


def grade(ground, bed):
    # The native hill crosses the outer lane diagonally. Cut only the bend
    # and blend back to the hillside outside the footway. Units are cm.
    for z in range(-420, -388, 2):
        for x in range(-1016, -988, 2):
            d = math.hypot(max(0, x + 1012), max(0, -z - 399))
            blend = min(1, max(0, (18.5 - d) / 4), (-388 - z) / 6, (x + 1016) / 6)
            i = (z + 1152) // 2 * 1601 + (x + 1600) // 2
            old = ground.grid[i]
            new = old - round(max(0, old - 632) * blend)
            if new != old:
                ground.bed[i] = [i, old, new]
                ground.grid[i] = new
    bed["grid"] = sorted(ground.bed.values())


def splice(raw, name, scene, mesh, shell=None, walk=None):
    """Replace only the road primitive. Keep other meshes and node bindings."""
    length = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20 : 20 + length])
    buf = raw[28 + length :]
    views, fields = doc["bufferViews"], doc["accessors"]
    pos, normal, color, index = fields[:4]
    desc = doc["nodes"][0]["extras"]["sourceSpans"][0]
    if (
        [a["componentType"] for a in fields[:4]] != [5126, 5120, 5121, 5123]
        or desc[1] * 3 != index["count"]
        or views[1]["byteStride"] != 4
    ):
        raise ValueError("原生华山道路顶点格式不符")
    chunks = [buf[v["byteOffset"] : v["byteOffset"] + v["byteLength"]] for v in views]
    if name == "hscourts":
        parcel.refit(chunks, walk)
    keep = bytearray()
    cursor = 0
    for start, end in CUT[name][1]:
        keep.extend(chunks[3][cursor : start * 6])
        cursor = end * 6
    keep.extend(chunks[3][cursor:])
    keep = streets.retire(name, chunks, keep)
    keep = lakeside.retire(name, chunks, keep)
    # Drop the orphaned vertices of the removed lanes. Other primitives
    # have separate accessors and keep their original indices and bindings.
    if name == "hsyard":
        used = memoryview(keep).cast("H")
        remap = {old: i for i, old in enumerate(sorted(set(used)))}
        for j, stride in enumerate((12, 4, 4)):
            chunks[j] = b"".join(
                chunks[j][i * stride : (i + 1) * stride] for i in remap
            )
            fields[j]["count"] = len(remap)
        keep = struct.pack(f"<{len(used)}H", *(remap[i] for i in used))
    base = pos["count"]
    n = len(mesh.points) + len(scene.positions) // 12
    if base + n > 65535:
        raise ValueError(f"{name} 路面顶点超过 uint16 容量 {base + n}")
    chunks[0] += b"".join(struct.pack("<3f", *p) for p in mesh.points) + scene.positions
    chunks[1] += bytes([0, 127, 0, 0]) * len(mesh.points) + b"".join(
        struct.pack("<3bx", *(round(127 * a) for a in v))
        for v in struct.iter_unpack("<3f", scene.normals)
    )
    chunks[2] += mesh.colors + scene.colors
    ids = [base + i for i in mesh.indices] + [
        base + len(mesh.points) + i for i in scene.indices
    ]
    chunks[3] = keep + struct.pack(f"<{len(ids)}H", *ids)
    for attr in (pos, normal, color):
        attr["count"] += n
    xyz = memoryview(chunks[0]).cast("f")
    pos.update(
        min=[min(xyz[i::3]) for i in range(3)], max=[max(xyz[i::3]) for i in range(3)]
    )
    delta = len(chunks[3]) // 6 - desc[1]
    desc[1] += delta
    if name == "hscourts":
        delta += spur.mesh(doc, chunks)
        delta += lowerdoors.mesh(doc, chunks)
        delta += parcel.open_front(doc, chunks)
        delta += nine.install(doc, chunks, walk)
        delta += upper.install(doc, chunks, walk)
        delta += entries.replace_balustrade(doc, chunks)
    if shell is not None:
        lake.lamps(doc, chunks)
        delta += court15.pack_shell(doc, chunks, shell)
    index["count"] = desc[1] * 3
    if walk is not None:
        streets.lamps(name, doc, chunks, walk)
        delta += landmarks.install(doc, chunks, name, walk)
    if name == "hscourts":
        import huashan_finish
        huashan_finish.apply(doc,chunks)
    return pack(doc, chunks), delta, len(doc["nodes"])


def pack(doc, chunks):
    body = bytearray()
    for view, block in zip(doc["bufferViews"], chunks):
        view.update(byteOffset=len(body), byteLength=len(block))
        body.extend(block)
        body.extend(bytes(-len(body) % 4))
    doc["buffers"][0]["byteLength"] = len(body)
    meta = _json(doc).encode()
    meta += b" " * (-len(meta) % 4)
    return (
        struct.pack(
            "<4sIII4s", b"glTF", 2, 28 + len(meta) + len(body), len(meta), b"JSON"
        )
        + meta
        + struct.pack("<I4s", len(body), b"BIN\0")
        + body
    )


def lerp(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def offset(a, n, d):
    return a[0] + n[0] * d, a[1] + n[1] * d


def canteen(mesh):
    # The western pair converge alongside Xiyuan. Their facing kerbs
    # crossed one another in front of the corner. Keep both outer kerbs
    # and fill the median only within this segment of the original GLB.
    west = [
        (-1128.45, -475.31),
        (-1123, -470),
        (-1111, -460),
        (-1108, -460),
        (-1104, -456),
        (-1100, -448),
        (-1084.9, -433.25),
    ]
    axis = (-0.742488, -0.66986)

    def across(p):
        u = sum((a - b) * c for a, b, c in zip(p, OUTER[-1], axis))
        q = offset(OUTER[-1], axis, max(0, u))
        return ((q[0] - p[0]) * 0.5, (q[1] - p[1]) * 0.5)

    for a, b in pairwise(west):
        x, z = across(a)
        y, w = across(b)
        m, n = offset(a, (x, z), 1), offset(b, (y, w), 1)
        if math.hypot(x, z) < 0.04 or math.hypot(y, w) < 0.04:
            continue
        # Tee end meets the original unmarked junction. Dashes stop
        # ahead of the pinch point where a central marking would mislead.
        mesh.band(
            m,
            n,
            -1,
            1,
            (32, 36, 38, 255),
            ends=[(-x, -z), (-y, -w)],
            lift=0.078,
            step=0.57,
        )
        if min(math.hypot(x, z), math.hypot(y, w)) > 1.47:
            for k in range(1, int(math.dist(m, n)) - 2, 5):
                mesh.band(
                    m,
                    n,
                    -0.056,
                    0.056,
                    (187, 186, 162, 255),
                    lift=0.102,
                    start=k,
                    end=math.dist(m, n) - k - 2,
                    step=0.4,
                )


def parking(site, placement, scene):
    """Retire the old 56 cm high white slab and its independent wall."""
    for page, chunk, first, count in [
        (96, 24, 2844, 9),
        (114, 4, 111, 22),
        (794, 6, 23, 4),
    ]:
        row = site.world["atlas"]["pages"][page]
        mask = next(
            r
            for r in placement["render"]
            if r["page"] == row[11] and r["chunk"] == chunk
        )
        mask["drop"] = sorted(mask["drop"] + [[first, count]])
    for name, n, start, length in [
        ("floor.-33.-13", 203, 21, 1),
        ("floor.-32.-13", 5, 4, 1),
        ("building.-32.-13", 10, 0, 10),
    ]:
        placement["physical"].append(
            {"id": "surface." + name, "faces": n, "drop": [[start, length]]}
        )

    parking_deck(scene)


def parking_deck(scene):
    # Preserve the landing at the kiosk and the original lobby ramp.
    # The shallow apron returns to a single low lip beside the bike rows.
    def h(x):
        return 6.86 - 0.41 * min(1, max(0, (x + 1026) / 5))

    def corner(x, y, up=0):
        return x, y + 0.003*(x+1033) - max(0.,x+1014)*.076*(y-395.55), h(x)+up

    def panel(x0, x1, y0, y1, colour, up=0, base=False):
        pts = [
            # Chamfer the north-east corner along the inner footway.
            corner(x, y, up)
            for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))
        ]
        scene.mesh(pts, [(0, 1, 2, 3)], colour)
        if base:
            a, b, c, d = pts
            scene.steps += [(a, b, c), (a, c, d)]
            depth = [(x, y, 6.14) for x, y, _ in pts]
            scene.mesh(
                pts + depth,
                [(0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)],
                "b5a699",
            )

    stops = [-1032.96, -1026, -1021, -1014, -1008.84]
    # The curved footway bows away from the straight chamfer beside the
    # last bicycle. Continue the slab just under the pavers, short of the kerb.
    fillet = (corner(stops[-2], 404.43), corner(stops[-1], 404.43),
              (-1010.32, 403.90, h(stops[-1])))
    scene.mesh(list(fillet), [(0, 1, 2)], "b2a99a")
    scene.steps.append(fillet)
    for a, b in pairwise(stops):
        panel(a, b, 395.55, 404.43, "d0c0b0", base=True)
        for j in range(3):
            y = 395.59 + 3.28 * j
            panel(a, b, y, y + 0.2, "ad7168", 0.006)
        panel(a, b, 395.55, 395.65, "d5a651", 0.011)
    for i in range(2, 23, 3):
        x = -1033 + i
        panel(x, x + 0.18, 395.74, 404.43, "ae726b", 0.007)


def trim_hill(site, hs, ground):
    # The grass in the original scene archive is separate from the terrain
    # grid. Lower matching vertices in the existing display masks only.
    masks = {}
    for placement in hs["placements"]:
        for mask in placement["render"]:
            masks.setdefault((mask["page"], mask["chunk"]), []).append(mask)
    row = site.world["atlas"]["pages"][114]
    chunks, data = _page(site, row)
    start = 0
    for j, (n, x, y, z, step, tex) in enumerate(chunks):
        ink = start + 18 * n
        if j in (4, 9):
            records = masks[row[11], j]
            edits = [{a: (b, c) for a, b, c in r["lower"]} for r in records]
            dropped = {
                i for r in records for a, b in r["drop"] for i in range(a, a + b)
            }
            for i in range(n):
                if i in dropped or data[ink + 3 * n + i] != 4:
                    continue
                xs = _axis(data, start, n, i, x, step, 0)
                zs = _axis(data, start, n, i, z, step, 2)
                ys = _axis(data, start, n, i, 0, 1, 1)
                dest = next(
                    (e for e in edits if any(3 * i + k in e for k in range(3))),
                    edits[0],
                )
                for k, (u, v, old) in enumerate(zip(xs, zs, ys)):
                    if not (-1019 < u < -990 and -420 < v < -388):
                        continue
                    dist = math.hypot(max(0, u + 1012), max(0, -v - 399))
                    if dist > 19:
                        continue
                    target = round((ground.height(u, v) - 0.23 - y) / step)
                    if target < dest.get(i * 3 + k, (old, old))[1]:
                        dest[i * 3 + k] = old, target
            for r, e in zip(records, edits):
                r["lower"] = [[i, *e[i]] for i in sorted(e)]
        start = ink + (4 if tex < 2 else 9) * n


def frontage(s):
    # Fill the narrow triangular gaps left by the original two separate
    # sidewalks, without projecting the courtyard onto the carriageway.
    def apron(points):
        vertices = [(x, y, s.ground(x, y) + 0.044) for x, y in points]
        s.mesh(vertices, [(0, 1, 2), (0, 2, 3)], "b2a99a")
        a, b, c, d = vertices
        s.steps.extend(((a, b, c), (a, c, d)))

    for i in range(377, 405):
        end = -1006.9 if i < 399 else -1007.6
        apron([(-1008.85, i), (end, i), (end, i + 1), (-1008.85, i + 1)])
    for i in range(23):
        x = -1032 + i
        edge = 404.4 + min(5.4, (-1009 - x) * 0.234)
        apron([(x, 404.45), (x + 1, 404.45), (x + 1, edge + 0.23), (x, edge + 0.49)])


def bicycle(s, x, y, base, paint, angle):
    """Compact static bicycles. ENU coordinates with a local forward axis."""
    co, si = math.cos(angle), math.sin(angle)

    def p(u, v, h):
        return x + u * co - v * si, y + v * co + u * si, base + h

    def tube(a, b, r, col):
        s.beam(p(*a), p(*b), r, r, col)

    for side in (-0.52, 0.52):
        ring = [
            (
                side + 0.31 * math.sin(i * math.pi / 7),
                0,
                0.33 + 0.31 * math.cos(i * math.pi / 7),
            )
            for i in range(15)
        ]
        for i, (a, b) in enumerate(pairwise(ring)):
            tube(a, b, 0.047, "272933")
            if not i % 3:
                tube((side, 0, 0.33), a, 0.013, "a8acb0")
    back, front, seat, axle, bars = (
        (-0.52, 0, 0.33),
        (0.52, 0, 0.33),
        (-0.26, 0, 0.8),
        (-0.06, 0, 0.31),
        (0.36, 0, 0.83),
    )
    for a, b in (
        (back, seat),
        (seat, axle),
        (back, axle),
        (axle, bars),
        (front, bars),
        (seat, bars),
    ):
        tube(a, b, 0.044, paint)
    tube(bars, (0.32, 0, 1.04), 0.032, "b1b6b5")
    tube((0.32, -0.29, 1.04), (0.32, 0.29, 1.04), 0.035, "36383a")
    s.box(p(-0.26, 0, 0.84), (0.23, 0.15, 0.076), "302f2e", angle)
    s.box(p(0.563, 0, 0.79), (0.27, 0.32, 0.17), "454749", angle)


def planter(s, x, y, h, angle=0):
    s.box((x, y, h + 0.225), (1.45, 0.61, 0.45), "596472", angle)
    s.box((x, y, h + 0.45), (1.51, 0.67, 0.064), "798490", angle)
    for i, c in enumerate(("577039", "668445", "476837", "647c39", "5a753d")):
        d = (i - 2) * 0.259
        s.cylinder(
            (x + d * math.cos(angle), y + d * math.sin(angle), h + 0.575),
            0.264,
            0.32 + 0.06 * (i % 2),
            c,
            6,
        )
    s.barriers.append(((x, y, h + 0.32), (1.42, 0.59, 0.64), angle))


def furnish(court, yard):
    for y in (378.45, 382.65, 387.1, 389.28, 391.46, 393.64):
        planter(court, -1009.48, y, 6.305, math.pi / 2)
    # Two bicycle rows with an open central aisle. Keep the west ramp,
    # courtyard opening and the maintenance door of the green kiosk clear.
    colours = ("364043", "6b8797", "303439", "b8c4c5", "87534a", "375775", "96968c")
    for j, y in enumerate((396.78, 402.84)):
        count = 10 if j else 12
        for i in range(count):
            x = -1020.52 + i * 0.9
            bicycle(
                yard,
                x,
                y,
                6.456,
                colours[(i + 3 * j) % 7],
                1.34 + (i % 3) * 0.12 + j * math.pi,
            )
        yard.barriers.append(((-1020.52+.45*(count-1), y, 6.91), (.9*count-.36, 1.55, .91), 0))
    x, y = -1013.4, 395.94
    yard.cylinder((x, y, 7.97), 0.042, 3.05, "e0ddcc", 8)
    for side, z in ((1, 9.36), (-1, 8.58)):
        yard.beam(
            (x, y, z - 0.54), (x + 0.38 * side, y, z - 0.22), 0.049, 0.049, "ece6d6"
        )
        for r, d in ((0.105, -0.12), (0.165, 0), (0.105, 0.12)):
            yard.cylinder((x + 0.38 * side, y, z + d), r, 0.13, "f6c864", 10)


def obstacles(world, scenes):
    for scene in scenes:
        for (x, y, h), (w, d, height), yaw in scene.barriers:
            key = "hsreal.east." + str(len(world["entities"]))
            world["index"][key] = {
                "pack": "campus.hsroads",
                "file": "tools/gamekit/huashan_east.py",
                "pointer": f"/entities/{len(world['entities'])}",
            }
            world["entities"].append(
                {
                    "id": key,
                    "name": "华山 · 路侧设施",
                    "p": [x, h, -y],
                    "yaw": yaw,
                    "body": {
                        "mode": "fixed",
                        "shape": "box",
                        "size": [w, height, d],
                        "friction": 0.72,
                    },
                }
            )


def hillside(s):
    """The filmed stair is opposite the door, on the mapped 693294867 path."""
    # ENU. The lower flight, white rail and stone revetment are visible
    # at 7-10 s. No measured heights are available. The path must rejoin
    # the existing fork at the top without a jump.
    co, si = 0.950756, 0.309941
    angle = math.atan2(si, co)

    def point(u, v, h):
        return -999.84 + co * u - si * v, 386.57 + si * u + co * v, h

    def support(points, colour):
        a, b, c, d = points
        s.mesh(points, [(0, 1, 2, 3)], colour)
        s.steps.extend([(a, b, c), (a, c, d)])
        floor = [(x, y, s.ground(x, y) - 0.18) for x, y, _ in points]
        s.mesh(
            points + floor,
            [(0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)],
            "9d9589",
        )

    # The final tread and path share the same vertices.
    for i in range(11):
        x, h = 4.72 + i * 0.35, 6.41 + (i + 1) * 0.133
        support(
            [
                point(x, -1, h),
                point(x + 0.35, -1, h),
                point(x + 0.35, 1, h),
                point(x, 1, h),
            ],
            "c7bca9" if i % 2 else "c0b7a7",
        )
        s.box(point(x + 0.028, 0, h + 0.006), (0.055, 2, 0.012), "ded4bf", angle)
    for side in (-1, 1):
        s.beam(
            point(4.72, 1.035 * side, 6.52),
            point(8.57, 1.035 * side, 7.92),
            0.14,
            0.4,
            "a69d90",
        )

    def top(u):
        return 7.873 - max(0, u - 10) * 0.18

    for a, b in ((8.57, 10), (10, 12), (12, 14), (14, 15.74)):
        support(
            [
                point(a, -1, top(a)),
                point(b, -1, top(b)),
                point(b, 1, top(b)),
                point(a, 1, top(a)),
            ],
            "bcae99",
        )

    # Seat the wall on the outer side of the footway. Tie the turf
    # behind it into the existing slope instead of leaving a hollow edge.
    edge = [
        (-995.69, 389.06),
        (-995.78, 393),
        (-996.11, 399.6),
        (-997.04, 404.9),
        (-999.3, 409.6),
        (-1002.82, 413.4),
    ]
    for a, b in pairwise(edge):
        (x0, y0), (x1, y1) = a, b
        length = math.dist(a, b)
        heading = math.atan2(y1 - y0, x1 - x0)
        mid = (x0 + x1) / 2, (y0 + y1) / 2
        s.box((*mid, 6.97), (length + 0.03, 0.31, 1.68), "958b79", heading)
        s.box((*mid, 7.83), (length + 0.04, 0.4, 0.1), "c5beb0", heading)
        s.barriers.append(((*mid, 7.14), (length, 0.31, 2.18), heading))
        # Offset masonry courses with individual joints.
        for row in range(5):
            n = math.ceil(length / 0.87)
            for j in range(n):
                u, v = lerp(a, b, (j + 0.5) / n)
                s.box(
                    (u, v, 6.54 + row * 0.274),
                    (length / n - 0.02, 0.333, 0.25),
                    ("998f80", "b1a997", "968e80", "a69d8d")[(j + row * 3) % 4],
                    heading,
                )
        for z in (8.23, 8.62):
            s.beam((*a, z), (*b, z), 0.05, 0.05, "eee9dd")
        n = math.ceil(length / 2.4)
        for j in range(n):
            s.cylinder((*lerp(a, b, j / n), 8.25), 0.032, 0.78, "eee9dd", 7)
        points = []
        for x, y in (a, b):
            d = max(0, 1 - (y - 389.06) / 10)
            points.extend(
                [
                    (x, y, 7.795),
                    (x + 6, y + 2 * d, max(s.ground(x + 6, y + 2 * d), 7.79)),
                    (x + 11, y + 3.6 * d, s.ground(x + 11, y + 3.6 * d) - 0.1),
                ]
            )
        s.mesh(points, [(0, 1, 4, 3), (1, 2, 5, 4)], "81945c")
        s.steps.extend(
            [
                (points[0], points[1], points[4]),
                (points[0], points[4], points[3]),
                (points[1], points[2], points[5]),
                (points[1], points[5], points[4]),
            ]
        )


def railing(s):
    # No. 13 looks down on the lower side of the road. Follow the grade
    # and leave both pedestrian crossings and the T junction clear.
    a, b = (-1034.84, 409.92), (-1079.44, 426.5)
    last = None
    for j in range(29):
        x, y = lerp(a, b, j / 28)
        h = s.ground(x, y) + 0.078
        s.cylinder((x, y, h + 0.47), 0.033, 0.97, "585f5b", 6)
        if last:
            for z in (0.18, 0.95):
                s.beam((*last[:2], last[2] + z), (x, y, h + z), 0.04, 0.044, "69726d")
            for k in range(1, 7):
                u, v, t = lerp(last, (x, y, h), k / 7)
                s.box((u, v, t + 0.55), (0.023, 0.023, 0.74), "717571")
        last = x, y, h
    s.barriers.extend(
        [
            (
                (
                    *lerp(a, b, (i + 0.5) / 12),
                    s.ground(*lerp(a, b, (i + 0.5) / 12)) + 0.5,
                ),
                (math.dist(a, b) / 12, 0.1, 0.95),
                -0.356,
            )
            for i in range(12)
        ]
    )


def garden_path(site, arch, placement):
    """No. 38: entry-4 terminates in a window across way 1207094787."""
    from huashan_pages import _entry_cuts, _fragments, _surfaces

    header, body = arch
    e = header["elevation"]
    target = ("campus.plot.1065818661", "entry-4")
    selected = {i for i, p in enumerate(e["parts"]) if tuple(p[:2]) == target}
    offset = 18 * sum(r[3] for r in header["pages"])
    pages = site.world["atlas"]["pages"]
    cuts = _fragments(body[offset : offset + 8 * e["mesh"][0]], pages, selected, 10)
    physical, boxes = _entry_cuts(site, site.world["atlas"], header, body, {target})
    placement["physical"].extend(physical)
    # Old ground trim is split between three detail levels. Restrict
    # matching to the tight box of the retired treads at each level.
    for page, expected in ((99, 18), (768, 93), (2193, 28)):
        row = pages[page]
        chunks, data = _page(site, row)
        faces = cuts[page]
        faces.update(_surfaces(row, chunks, data, None, {}, boxes, []))
        if len(faces) != expected:
            raise ValueError("38 号楼旧门阶分片已变")
        start = 0
        for j, (n, *_) in enumerate(chunks):
            drops = []
            for i in sorted(f - start for f in faces if start <= f < start + n):
                if drops and sum(drops[-1]) == i:
                    drops[-1][1] += 1
                else:
                    drops.append([i, 1])
            if drops:
                placement["render"].append(
                    {
                        "page": row[11],
                        "chunk": j,
                        "fragment": start,
                        "faces": n,
                        "drop": drops,
                        "lower": [],
                    }
                )
            start += n


def streetscape(placements, ground):
    # Move existing trees with their original trunks and crowns. Never
    # instantiate a second copy over the old collision cylinder.
    moves = [
        (544, -99740, 666, -39890, -993.8, -398.9, 7.79),
        (8633, -98850, 688, -39590, -989.7, -395.7, 7.79),
        (545, -99090, 638, -38170, -993.8, -382, None),
        (4607, -102660, 680, -43450, -1035.9, -408.9, None),
        (481, -106160, 428, -41220, -1059.39, -418.25, None),
        (8583, -107700, 294, -42120, -1078.86, -427.25, None),
        (8584, -105600, 456, -40610, -1052.6, -415.65, None),
    ]
    rows = placements["hsyard"]["trees"]
    rows[:] = [r for r in rows if r[0] != 8584]
    for i, x, h, z, u, v, y in moves:
        rows.append(
            [
                i,
                x,
                h,
                z,
                round(u * 100),
                round(100 * (ground.height(u, v) if y is None else y)),
                round(v * 100),
            ]
        )
    rows.sort()


def supports(atlas):
    """Only apply the triangle ranges against their surveyed base layers."""
    return atlas["navigation"]["sha256"] == NAV and any(
        ref["path"].split("/")[1].split(".")[0] == "hsreal" and ref["sha256"] == HS
        for ref in atlas["layers"]
    )


def apply(staged):
    check()
    site = Release(staged)
    world = dict(site.world)
    atlas = world["atlas"]
    campus = site.manifest["maps"]["campus"]
    surface = campus["surface"]
    pending = {}
    refs = {ref["path"].split("/")[1].split(".")[0]: ref for ref in atlas["layers"]}
    nav = atlas["navigation"]
    if not supports(atlas):
        raise ValueError("华山东门底图已更新，需复核模型及碰撞范围")

    def replace(ref, data):
        old = _filename(ref)
        del site.manifest["files"][old]
        ref.update(sha256=sha(data), bytes=len(data))
        name = _filename(ref)
        pending[name] = data
        site.html = site.html.replace('href="./' + old + '"', 'href="./' + name + '"')
        return name

    def encode(ref, head, body):
        meta = _json(head).encode()
        data = gzip.compress(struct.pack("<I", len(meta)) + meta + body, mtime=0)
        if ref is nav:
            surface["navigation"] = replace(ref, data)
        else:
            i = atlas["layers"].index(ref)
            surface["layers"][i] = replace(ref, data)

    hs, contacts = _read(site, refs["hsreal"])
    header, body = _read(site, refs["roadbed"])
    bed = header["roadbed"]
    ground = Ground(*_read(site, atlas["contact"]), bed)
    grade(ground, bed)
    landmarks.approaches(ground, bed)
    fit, payload = _read(site, refs["sitefit"])
    lake.datum(ground, fit["fit"])
    streets.landing(ground, fit["fit"])
    paths = entries.walks(parcel=True)
    upper_cells = entries.fine_grade(ground, bed, paths, site)
    head, costs = _read(site, nav)
    encode(nav, head, entries.route_walks(head, routing(head, costs), paths))
    bed["navigation"] = nav["sha256"]
    placements = {p["asset"]: p for p in hs["placements"]}
    trim_hill(site, hs, ground)
    entries.settle_grass(site, placements, ground, paths, fit["fit"], bed)
    parcel.strip_old_paths(site, fit["fit"])
    bend.install(site, fit["fit"])
    court15.mask(site, placements, bed)
    old = refs["roadbed"]["sha256"]
    encode(refs["roadbed"], header, body)
    for key in ("districts", "central", "taishan", "northbank"):
        header, body = _read(site, refs[key])
        for site_entry in header["placements"]:
            survey = site_entry.get("survey", {})
            if survey.get("road") == old:
                survey["road"] = refs["roadbed"]["sha256"]
        encode(refs[key], header, body)

    fit["fit"]["roadbed"] = refs["roadbed"]["sha256"]
    # The west approach replaces one row of the old bank. Keep all
    # other site fitting, including the strip in front of the garage doors.
    retained = []
    for idx, old_height, new_height in fit["fit"]["grid"]:
        x, z = 2 * (idx % 1601) - 1600, 2 * (idx // 1601) - 1152
        # Do not reapply the old diagonal ramp after fitting the bend.
        if idx in upper_cells:
            continue
        if lake.inside(x, -z) or lake.verge(x, -z) or basement.inside(x, -z) and basement.grade_at(x, -z)[1] > 0:
            continue
        if ground.grid[idx] != old_height:
            if not (-1110 <= x <= -1096 and z == -386):
                raise ValueError("华山路基与现有场地高程冲突")
            continue
        retained.append([idx, old_height, new_height])
    fit["fit"]["grid"] = retained
    # Relocated trunks use the new verge elevation.
    fit["fit"]["roots"] = [
        r
        for r in fit["fit"]["roots"]
        if r[0] not in (481, 8584) and r[0] not in entries.TREES
    ]
    scenes = {k: Scene(site, ground) for k in CUT}
    meshes = {k: Surface(ground) for k in CUT}
    canteen(meshes["hsyard"])
    court, yard = scenes["hscourts"], scenes["hsyard"]
    parking(site, placements["hsyard"], yard)
    frontage(court)
    furnish(court, yard)
    hillside(court)
    railing(yard)
    shell = court15.build_shell(site, ground)
    court15.square(scenes, meshes, planter, bicycle)
    entries.walk_meshes(meshes, paths)
    entries.squares(meshes)
    platform = xiyuan.extend(site, fit["fit"], ground, scenes["hsnorth"].steps)
    xiyuan.furniture(platform, scenes["hsnorth"])
    loop = {k: Scene(site, ground) for k in ("hscourts", "hslane", "hsyard")}
    lake.build(site, fit["fit"], platform, yard, meshes["hsyard"], loop["hscourts"])
    entries.halls(court, world)
    basement.foundations(loop["hsyard"])
    parcel.build(loop, world, planter)
    streets.sidewalk(loop["hsyard"], bicycle)
    streets.apron(loop["hslane"])
    streets.surface(loop["hslane"], True)
    streets.surface(loop["hscourts"], False)
    # Travel anchor is at the threshold, not the roof or shared plot centroid.
    court15.address(world)
    # The shorter forecourt only has space for the planters. Keep both
    # glazed portals, side doors and the middle of each approach clear.
    for x, y in [
        (-927.35, 258.1),
        (-927.35, 260.0),
        (-929.9, 266.65),
    ]:
        planter(court, x, y, court.ground(x, y) + 0.083, math.pi / 2)
    for i, colour in enumerate(("4c7779", "a05f3b", "607188", "414952", "75869b")):
        x, y = -941.6 + i * 1.02, 268.06
        bicycle(court, x, y, court.ground(x, y) + 0.106, colour, 1.31)
    court.barriers.append(
        ((-939.56, 268.06, court.ground(-939.56, 268.06) + 0.53), (4.96, 1.68, 0.90), 0)
    )

    entries.open_arc(placements["hscourts"])
    parcel.contacts(placements["hscourts"], loop["hscourts"])
    spur.install(site, placements["hscourts"], loop["hscourts"])
    lowerdoors.install(site, placements["hscourts"], loop["hscourts"])
    entries.tree_positions(site, placements, ground, bed)
    landmarks.hide_entry(site, placements["hsactivity"])
    landmarks.park(world, ground)
    landmarks.stadium(placements["hstrack"])
    basement.display(site, fit["fit"], ground, placements, bed)
    terrain = basement.contacts(site, fit["fit"], ground, world)
    encode(refs["sitefit"], fit, payload)
    streetscape(placements, ground)
    garden_path(site, court.arch, placements["hsagro"])
    for e in world["entities"]:
        if e["id"] == "fleet.post":
            e["p"] = [-1013, 7.271, -380.3]
            e["ride"]["parkPitch"] = 0
            for key in ("entry", "stand"):
                e["ride"]["access"][key] = [-1012.52, 6.32, -381.71]

    targets = {name: spec[0] for name, spec in CUT.items()} | landmarks.TARGETS
    # This survey predates the higher star-lake arch. Keep the original
    # bridge and its matching contacts together in the local preview.
    del targets["hslake"]
    for name, digest in targets.items():
        ref = world["models"][name]
        data = regular(site.root, _filename(ref)).read_bytes()
        if sha(data) != digest or hs["models"][name] != digest:
            raise ValueError("华山路面切片版本变化 " + name)
        if name in landmarks.TARGETS:
            scenes[name] = Scene(site, ground)
            raw = gzip.decompress(data)
            length = struct.unpack_from("<I", raw, 12)[0]
            doc = json.loads(raw[20 : 20 + length])
            buf = raw[28 + length :]
            chunks = [
                buf[v["byteOffset"] : v["byteOffset"] + v["byteLength"]]
                for v in doc["bufferViews"]
            ]
            delta = landmarks.install(doc, chunks, name, scenes[name])
            ref["nodes"] = ref["instances"] = len(doc["nodes"])
            raw = pack(doc, chunks)
        else:
            raw, delta, nodes = splice(
                gzip.decompress(data),
                name,
                scenes[name],
                meshes[name],
                shell if name == "hsyard" else None,
                loop.get(name),
            )
            if name in loop:
                ref["nodes"] = ref["instances"] = nodes
        campus["paths"][name] = replace(ref, gzip.compress(raw, mtime=0))
        region = next(r for r in campus["regions"] if r["asset"] == name)
        region["sha256"] = ref["sha256"]
        ref["rawBytes"] = len(raw)
        ref["triangles"] += delta
        hs["models"][name] = placements[name]["sha256"] = ref["sha256"]
    obstacles(world, [*scenes.values(), *loop.values()])
    yard.steps.extend(loop["hsyard"].steps)
    court.steps.extend(loop["hscourts"].steps)
    landmarks.locations(world)
    pages, steps = _step_pages(
        yard.steps + court.steps + scenes["hsnorth"].steps + scenes["hsactivity"].steps
    )
    hs["pages"].extend(pages)
    # The engine uses floor pages to mask procedural blades, independent
    # of the turf mesh. Keep the real treads separate from these aprons.
    paving, floor = _step_pages(scenes["hsactivity"].paving + loop["hscourts"].paving)
    for row in paving:
        row[2] = "hsreal-activity-floor"
    hs["supports"].append("hsreal-activity-floor")
    hs["pages"].extend(paving)
    encode(refs["hsreal"], hs, contacts + steps + floor)
    truck_ride.install(world, campus, pending)
    site.html = parcel.indoor_view(site.html)
    basement.publish(site, *terrain, pending, replace, _json)
    return finish(site, world, pending, "huashan-east")
