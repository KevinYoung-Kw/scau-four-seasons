# SPDX-License-Identifier: MIT
"""Fit the individual Blender studies to the existing game survey (ENU metres)."""

import gzip
import itertools
import math
import struct
from collections import Counter
from copy import deepcopy
from functools import lru_cache

from huashan_pages import _page
from huashan_scene import cross, difference, local, tint, unit
from huashan_sport import LEVEL, TRACK, Frame
from runtime import ROOT, regular

TARGETS = {
    "hsactivity": "bca517d5d3d61b4a0a0b305e897ce7c373867db2189aed1b5db3a0c9df718377",
    "hstrack": "a9f1bd42705139538bbb9d4d5c301fb293176e15a0d40673bd719d3a1fe49172",
    "hslake": "3283283191a5121ff55f3f25f06f7c65a6943889c9ce80f5ebf2d11bc7b61ed9",
}
# Visible bridge only. The WSP has separate near, medium and distant pages.
# Keep the abutting shore, lake, footpath and its entire collision profile.
OLD_BRIDGE = {
    "b3405fd77b75ca5d": {7: [(174, 128), (393, 127)]},
    "0dcd2d7d889928cf": {
        23: [(19, 4)],
        24: [(0, 50), (51, 11)],
        25: [(0, 56), (66, 14)],
    },
    "4dd0b75d37de2bbb": {i: [(0, n)] for i, n in enumerate((18, 28, 8, 4, 8))},
    "2303815d61057c9c": {i: [(0, n)] for i, n in enumerate((2, 14, 16))},
}
OLD_ENTRY = {
    "45b12c1284970227": {6: [(2148, 16)]},
    "16331e904034bd96": {40: [(4, 2), (48, 62)]},
    "f1c14cde92a522a9": {1: [(26, 12)]},
}
PLANTS = {
    118: (-1436.7, 332.2),
    4185: (-1459.6, 287.5),
    11761: (-1459.6, 280.2),
    4658: (-975.3, 181.2),
    12253: (-943.8, 185.8),
    12254: (-949.2, 180.2),
}
# Local centre, facade length, original depth, final depth, wall height.
# Retain each east facade. The north study crossed the neighbouring building
# at x=-1449.7, and the other two were drawn over the rear embankment.
BLOCKS = {
    "south": (-60.7, -23.8, 12.95, 17, 15.75, 4.77),
    "middle": (-61, -7.85, 18.34, 18.4, 12.75, 4.58),
    "north": (-61.8, 16.65, 28.14, 20, 13.4, 8.31),
}
HALL = 2.15  # first step datum, not interior finish level


def retire(site, placement, faces, expected):
    rows = placement["render"]
    lookup = {(r["page"], r["chunk"]): r for r in rows}
    count = 0
    for page in site.world["atlas"]["pages"]:
        key = page[11]
        if key not in faces:
            continue
        chunks, _ = _page(site, page)
        for i, runs in faces[key].items():
            n = chunks[i][0]
            r = lookup.get((key, i))
            if r is None:
                r = {
                    "page": key,
                    "chunk": i,
                    "fragment": sum(c[0] for c in chunks[:i]),
                    "faces": n,
                    "lower": [],
                }
                rows.append(r)
            merged = sorted([a, b] for a, b in r.get("drop", []) + runs)
            end = 0
            for a, length in merged:
                if a < end or a + length > n:
                    raise ValueError("华山旧面编号已变化")
                end = a + length
            r["drop"] = merged
            count += sum(k for _, k in runs)
    if count != expected:
        raise ValueError(f"华山旧面不全 {count}")


def hide_bridge(site, placement):
    retire(site, placement, OLD_BRIDGE, 488)


def hide_entry(site, placement):
    # The new south stair is the full width of the colonnade.
    retire(site, placement, OLD_ENTRY, 92)
    placement["physical"].append(
        {
            "id": "surface.architecture-entry-1-614119144.-31.-7",
            "faces": 10,
            "drop": [[0, 10]],
        }
    )


def model(name, transform):
    """Read only the triangle PLY variant written by export_huashan.py."""
    data = gzip.decompress(
        regular(ROOT, f"game/roads/landmarks/{name}.ply.gz").read_bytes()
    )
    header, buf = data.split(b"end_header\n", 1)
    n = int(header.split(b"element vertex ")[1].splitlines()[0])
    m = int(header.split(b"element face ")[1].splitlines()[0])
    if len(buf) != 12 * n + 16 * m:
        raise ValueError("华山场景模型长度错误 " + name)
    vertices = [transform(*p) for p in struct.iter_unpack("<3f", buf[: 12 * n])]
    for k, a, b, c, rgb in struct.iter_unpack("<B3I3s", buf[12 * n :]):
        if k != 3:
            raise ValueError("需要三角形 " + name)
        yield (vertices[a], vertices[b], vertices[c]), rgb + b"\xff"


def bridge(x, y, z):
    # The stone courses, supports and railings already carry their final profile.
    from huashan_bridge import place
    return place(x, y, z)


def stadium(placement):
    # The base atlas still has the long sides and end caps of six former
    # 84 m seating blocks. Keep the native split-stand hsreal-barrier pages
    # and replace only this obsolete, continuous obstruction behind them.
    for x, z, n, first, length in [
        (-45, -11, 12, 0, 12),
        (-45, -10, 12, 0, 12),
        (-45, -9, 12, 0, 12),
        (-45, -8, 22, 8, 10),
        (-46, -8, 4, 2, 2),
    ]:
        placement["physical"].append(
            {
                "id": f"surface.wall-ground.{x}.{z}",
                "faces": n,
                "drop": [[first, length]],
            }
        )


def locations(world):
    bridge = next(e for e in world["entities"] if e["id"] == "huashan.bridge")
    bridge["anchor"]["aliases"].extend(["星湖石拱桥", "星湖桥"])
    for key, label, p, target, aliases in [
        (
            "huashan.activity",
            "华山 · 新学活南广场",
            [-962, 1.58, -184],
            [-967, 5.8, -206],
            ["新学活", "36号楼南门"],
        ),
        (
            "huashan.stands",
            "华山田径场 · 西看台",
            [-1406, -6.31, -289],
            [-1434, -3.15, -294],
            ["华山西看台"],
        ),
    ]:
        if key in world["index"]:
            raise ValueError("重复的华山地图位置 " + key)
        world["index"][key] = {
            "pack": "campus.hsroads",
            "file": "tools/gamekit/huashan_landmarks.py",
            "pointer": f"/entities/{len(world['entities'])}",
        }
        world["entities"].append(
            {
                "id": key,
                "name": label,
                "p": p,
                "tags": ["campus", "district.huashan"],
                "anchor": {"target": target, "travel": True, "aliases": aliases},
            }
        )


def track(scene):
    frame = Frame(scene, *TRACK)
    scene.barriers.append((frame.p(-50.2, 0, 1.54), (0.08, 68, 4.97), frame.a))
    for key, (u, v, w, d, depth, height) in BLOCKS.items():
        front = u + d / 2

        def adapt(x, y, z, front=front, d=d, depth=depth):
            # Scale just the back wall depth. The window returns, air
            # conditioners and parapet facing the track retain their sizes.
            dx = (x - TRACK[0]) * frame.c + (y - TRACK[1]) * frame.s
            shift = max(0, front - 3 - dx) * (d - depth) / (d - 3)
            return x + frame.c * shift, y + frame.s * shift, LEVEL + z - 0.275

        yield from model(key, adapt)
        scene.barriers.append(
            (
                frame.p(front - depth / 2, v, height / 2 - 0.36),
                (depth, w, height + 0.45),
                frame.a,
            )
        )
    # Ground the six posts of the canopy against the existing split terrace.
    for i in range(6):
        frame.box(-49.56, -12.4 + i * 4.96, 0.18, 0.129, 0.129, 1.56, "858881")

    def post(x, y, z):
        u = (x - TRACK[0]) * frame.c + (y - TRACK[1]) * frame.s
        v = (y - TRACK[1]) * frame.c - (x - TRACK[0]) * frame.s
        # Move both mast endpoints and the luminaire clear of the canopy.
        if abs(u + 48) < 0.46 and abs(v) < 1.91 and (z > 10 or z < 0):
            x -= 2.22 * frame.c
            y -= 2.22 * frame.s
        return x, y, LEVEL + (z if z > 0 else z - 0.42)

    for side in (-48, 46):
        for y in (-37, 0, 37):
            x = -50.22 if side == -48 and y == 0 else side
            frame.box(x, y, -0.23, 0.47, 0.47, 0.54, "88897e")
            scene.barriers.append((frame.p(x, y, 1.47), (0.36, 0.36, 3.9), frame.a))
    yield from model("stands", post)


def approaches(ground, bed):
    # Grade the two short landings on the native 2 m walk grid. A raised
    # collision slab above the path would block traces along the path itself.
    def raise_to(x, y, h):
        k = (x + 1600) // 2 + (1152 - y) // 2 * 1601
        original = ground.grid[k]
        target = round(h * 100)
        if target <= original:
            return
        if ground.lake(x, -y) or target - original > 80:
            raise ValueError("学活门前高差超限")
        baseline = ground.bed[k][1] if k in ground.bed else original
        ground.grid[k] = target
        ground.bed[k] = [k, baseline, target]

    for x in range(-1002, -987, 2):
        for y in (176, 178, 180, 182):
            blend = min(1, (y - 174) / 6) * min(1, (8.5 - abs(x + 995.51)) / 5.3)
            h = ground.height(x, -y)
            raise_to(x, y, h + (HALL - 0.04 - h) * blend)
    for x in range(-978, -947, 2):
        for y in range(196, 205, 2):
            h = ground.height(x, -y)
            side = min(1, (y - 194) / 4, max(0, (-x - 972) / 3))
            t = max(side, (y - 196) / 8 * min(1, (x + 980) / 4, (-948 - x) / 4))
            raise_to(x, y, h + (HALL - 0.05 - h) * t)
    bed["grid"] = sorted(ground.bed.values())


def paving(scene):
    # The study's 26 m flat slab would cut across 860508655 and float above
    # the drive. Subdivide at its actual tile joints, easing into the steps.
    @lru_cache(None)
    def level(x, y):
        return scene.ground(x, y) + 0.059

    xs = [-977.72, -976.83, -975.92] + [-974.71 + i * 26.22 / 26 for i in range(27)]
    ys = [186.235 + i * 18.62 / 20 for i in range(21)]
    for i, (a, b) in enumerate(itertools.pairwise(xs)):
        for j, (u, v) in enumerate(itertools.pairwise(ys)):
            if i < 3 and j < 9:
                continue
            quad = [(x, y, level(x, y)) for x, y in [(a, u), (b, u), (b, v), (a, v)]]
            scene.mesh(
                quad,
                [(0, 1, 2), (0, 2, 3)],
                ("c9c0b1", "cdc5b6", "c5bdad", "cec4b4")[(i + 2 * j + i * j) % 4],
            )
            scene.paving.extend(
                [(quad[0], quad[1], quad[2]), (quad[0], quad[2], quad[3])]
            )
            for k, edge in enumerate(
                [
                    j == 0 or (i < 3 and j == 9),
                    i == len(xs) - 2,
                    j == len(ys) - 2,
                    i == 0 or (i == 3 and j < 9),
                ]
            ):
                if edge:
                    p, q = quad[k], quad[(k + 1) % 4]
                    scene.mesh(
                        [p, (*p[:2], p[2] - 0.52), (*q[:2], q[2] - 0.52), q],
                        [(0, 1, 2, 3)],
                        "968d7e",
                    )

    def terrace(x, y, z):
        if y > 205:
            return x, y, scene.ground(x, y) + 0.04 + z
        if x < -970 and 189.3 < y < 192.1:
            x += 1.24
            y -= 2.18
        return x, y, level(x, y) + z

    for i, row in enumerate(model("square", terrace)):
        # The six circular planters and the north beds follow the paving.
        if i >= 46 * 12:
            yield row


def access(scene):
    # Two pairs of radial doors share the study's three original treads.
    # Close their open undersides and grade out to the existing circular path.
    cx, cy = -995.51, 200.49
    for k in (35, 36, 47, 0):
        angle = (k + 0.5) * math.tau / 48
        for i in range(3):
            r = 18.83 + 0.35 * i
            top = HALL + 0.282 - 0.12 * i
            scene.box(
                (cx + r * math.cos(angle), cy + r * math.sin(angle), top - 0.648),
                (2.55, 0.434, 1.17),
                "afa99c",
                angle + math.pi / 2,
            )

    # The paved south approach rises from the existing lawn to the sill.
    # Blend it laterally into the east-west footpath so that it stays open.
    def point(i, j):
        x = cx + i * 0.5
        y = 174.5 + j * 0.5
        h = scene.ground(x, y) + 0.054
        return x, y, h

    for i in range(-17, 17):
        for j in range(15):
            corners = [
                point(i, j),
                point(i + 1, j),
                point(i + 1, j + 1),
                point(i, j + 1),
            ]
            scene.mesh(
                corners,
                [(0, 1, 2), (0, 2, 3)],
                "c2b9aa" if abs(i + 0.5) < 6 else "b5a68f",
            )
            a, b, c, d = corners
            scene.paving.extend([(a, b, c), (a, c, d)])
            if j == 14:
                scene.mesh([c, (*c[:2], 1), (*d[:2], 1), d], [(0, 1, 2, 3)], "988775")


def park(world, ground):
    # The old parking pose is inside the planter on the rebuilt plaza.
    e = next(e for e in world["entities"] if e["id"] == "fleet.stock.139")

    def foot(x, y):
        return [x, ground.height(x, -y) + 0.059, -y]

    e["p"] = foot(-953.14, 189.04)
    e["p"][1] += 0.5865325
    e["ride"]["access"].update(
        entry=foot(-954.12, 190.23),
        stand=foot(-953.96, 189.17),
        trail=[foot(-955, 190.4), foot(-954.12, 190.23)],
    )
    e["ride"]["parkPitch"] = math.atan(
        ground.height(-953.14, -189.54) - ground.height(-953.14, -188.54)
    )

    # Parked bikes are also drawn from a static atlas until the first ride.
    # Only update its destination pose, keeping the baked origin and face ranges.
    stock = next(row for row in world["atlas"]["stock"]["units"] if row[0] == e["id"])
    stock[1] = foot(-953.14, 189.04)
    stock[4] = e["ride"]["parkPitch"]


def activity(scene):
    def place(x, y, z):
        return x, y, z + HALL

    # Close the hillside gap under the original drum and the irregular wing.
    scene.cylinder((-995.51, 200.49, HALL - 0.74), 18.50, 1.4, "8a8175", 96)
    for key in ("rotunda", "skylight", "careers", "wing"):
        edges = Counter()
        for points, colour in model(key, place):
            heights = [p[2] - HALL for p in points]
            if key == "wing" and all(abs(h - 0.272) < 0.0001 for h in heights):
                for a, b in zip(points, points[1:] + points[:1]):
                    edges[tuple(sorted((a, b)))] += 1
            if max(heights) - min(heights) < 0.0001 and 0 < heights[0] < 0.46:
                a, b, c = points
                area = cross(difference(b, a), difference(c, a))[2]
                # Register the actual tread triangles, not a guessed ramp.
                if area > 0.06 and (
                    (
                        key == "wing"
                        and 204.75 < a[1] < 206.4
                        and any(
                            abs(heights[0] - h) < 0.001
                            for h in (0.4535, 0.3065, 0.1595, 0.0125)
                        )
                    )
                    or (
                        key == "rotunda"
                        and any(
                            abs(heights[0] - h) < 0.001 for h in (0.354, 0.234, 0.114)
                        )
                    )
                ):
                    scene.steps.append(points)
            yield points, colour
        for (a, b), count in edges.items():
            if count == 1:
                scene.mesh(
                    [a, b, (*b[:2], 0.45), (*a[:2], 0.45)],
                    [(0, 1, 2, 3), (3, 2, 1, 0)],
                    "998d81",
                )
    for i in range(4):
        scene.box(
            (-964.466, 206.13 - i * 0.368, HALL - 0.2 + 0.0735 * (3 - i)),
            (26.19, 0.411, 0.41 + 0.147 * (3 - i)),
            "9c968b",
        )
    scene.paving = []
    access(scene)
    yield from paving(scene)


def triangles(name, scene):
    if name == "hsactivity":
        yield from activity(scene)
    elif name == "hstrack":
        yield from track(scene)
    elif name == "hslake":
        yield from model("bridge", bridge)
    # Adaptive aprons and foundations generated on the current game terrain.
    pts = [(x, -z, y) for x, y, z in struct.iter_unpack("<3f", scene.positions)]
    for i in range(0, len(scene.indices), 3):
        a, b, c = scene.indices[i : i + 3]
        yield (pts[a], pts[b], pts[c]), bytes(scene.colors[a * 4 : a * 4 + 4])


def batches(stream):
    """Flat-shaded indexed batches, keeping every primitive within uint16."""
    ids = {}
    parts = [bytearray() for _ in range(4)]
    for (a, b, c), colour in stream:
        if len(ids) > 65532:
            yield parts
            ids = {}
            parts = [bytearray() for _ in range(4)]
        v = cross(difference(b, a), difference(c, a))
        if math.hypot(*v) < 1e-9:
            continue
        x, y, z = unit(v)
        normal = struct.pack("<3bx", round(127 * x), round(127 * z), round(-127 * y))
        for point in (a, b, c):
            key = (point, normal, colour)
            if key not in ids:
                ids[key] = len(ids)
                parts[0].extend(local(point))
                parts[1].extend(normal)
                parts[2].extend(colour)
            parts[3].extend(struct.pack("<H", ids[key]))
    if ids:
        yield parts


def layers(doc, name, scene):
    """Keep clear panels out of the opaque campus batches and their depth writes."""
    stream = triangles(name, scene)
    if name == "hscourts" and getattr(scene, "glazing", None):
        import huashan_finish as finish

        brick, turf, paving, mosaic = [], [], [], []
        tile = tint('c9afa4')
        asphalt = []
        bitumen = tint('4a4b51')
        paver = tint(finish.PAVERS)
        groups = [
            (
                "Lower stair windows",
                ("c6e4ed", "cce7eb", "cce2e3", "bddde6"),
                [0.31, 0.44, 0.48],
            ),
            ("Counter lighting", ("fffceb", "ffffff"), [0.44, 0.43, 0.38]),
        ]
        colours = {
            tint(c): i for i, (_, palette, _) in enumerate(groups) for c in palette
        }
        fittings = [[] for _ in groups]

        def solids():
            for points, col in stream:
                if col==bitumen and 284<points[0][1]<311 and points[0][0]<-960:
                    asphalt.append((points, finish.WHITE))
                    continue
                if col == tint("a7a8a4"):
                    paving.append((points,tint("b9bfbe")))
                    continue
                if col == tile:
                    mosaic.append((points,finish.WHITE))
                    continue
                if col in finish.PAINT:
                    brick.append((points, finish.WHITE))
                    continue
                if col in finish.TURF and points[0][1] > 285:
                    turf.append((points, finish.WHITE))
                    continue
                if (
                    col == paver
                    and (points[0][0] <= -1016 or 334 <= points[0][1] <= 437 or
                         -978.01 <= points[0][0] <= -945.75 and 284 <= points[0][1] <= 288)
                ):
                    paving.append((points, finish.WHITE))
                    continue
                key = colours.get(col)
                if key is not None:
                    _, y, z = points[0]
                    if (
                        key == 0
                        and 300.59 < y < 300.65
                        or key == 1
                        and 279 < y < 284.1
                        and 3.35 < z < 3.67
                    ):
                        fittings[key].append((points, col))
                        continue
                yield points, col

        for parts in batches(solids()):
            yield parts, 0
        for layer, surfaces in (
            (finish.BRICK, brick),
            (finish.LAWN, turf),
            (finish.PAVING, paving),
            (finish.MOSAIC, mosaic),
            (finish.ASPHALT,asphalt),
        ):
            slot = len(doc["materials"])
            doc["materials"].append(
                {
                    "name": layer,
                    "doubleSided": True,
                    "pbrMetallicRoughness": {
                        "metallicFactor": 0,
                        "roughnessFactor": 0.86,
                    },
                }
            )
            for parts in batches(surfaces):
                yield parts, slot
        for (label, _, emission), items in zip(groups, fittings):
            if not items:
                continue
            slot = len(doc["materials"])
            doc["materials"].append(
                {
                    "name": label,
                    "doubleSided": True,
                    "emissiveFactor": emission,
                    "pbrMetallicRoughness": {
                        "metallicFactor": 0,
                        "roughnessFactor": 0.45,
                    },
                }
            )
            for parts in batches(items):
                yield parts, slot
    else:
        for parts in batches(stream):
            yield parts, 0
    if not getattr(scene, "glazing", None):
        return
    material = len(doc["materials"])
    doc["materials"].append(
        {
            "name": "Parcel glass",
            "doubleSided": True,
            "alphaMode": "BLEND",
            "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.16},
        }
    )
    for parts in batches(scene.glazing):
        yield parts, material


def install(doc, chunks, name, scene):
    """Replace the old hall in place. Reuse the original track, lake and lamps."""
    tag = {
        "hslake": "613986242",
        "hstrack": "west",
        "hsactivity": "614119144",
        "hscourts": "parcel",
        "hslane": "waterside",
        "hsyard": "xiyuan",
    }[name]
    source = name.removeprefix("hs")
    delta = 0
    for i, (parts, material) in enumerate(layers(doc, name, scene)):
        n = len(parts[3]) // 6
        if name == "hsactivity" and not i:
            slot = 1
            if doc["nodes"][slot]["name"] != "hsactivity-614119144-0":
                raise ValueError("华山学生活动中心模型有变")
            delta -= len(chunks[7]) // 6
        else:
            slot = len(doc["nodes"])
            index = slot * 4
            doc["scenes"][0]["nodes"].append(slot)
            doc["nodes"].append({"mesh": slot})
            doc["meshes"].append(
                {
                    "primitives": [
                        {
                            "attributes": {
                                "POSITION": index,
                                "NORMAL": index + 1,
                                "COLOR_0": index + 2,
                            },
                            "indices": index + 3,
                            "material": material,
                        }
                    ]
                }
            )
            doc["bufferViews"].extend(deepcopy(doc["bufferViews"][:4]))
            doc["accessors"].extend(deepcopy(doc["accessors"][:4]))
            chunks.extend([None] * 4)
        doc["nodes"][slot].update(
            name=f"{name}-{tag}-{i}",
            extras={
                "siteZone": "shell",
                "sourceSpans": [[0, n, f"huashan-{source}.{tag}"]],
            },
        )
        j = slot * 4
        chunks[j : j + 4] = parts
        for k in range(4):
            doc["accessors"][j + k].update(
                bufferView=j + k, count=n * 3 if k == 3 else len(parts[0]) // 12
            )
        xyz = memoryview(parts[0]).cast("f")
        doc["accessors"][j].update(
            min=[min(xyz[k::3]) for k in range(3)],
            max=[max(xyz[k::3]) for k in range(3)],
        )
        delta += n
    return delta
