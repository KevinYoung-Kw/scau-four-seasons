# SPDX-License-Identifier: MIT
"""Remove the three old high landings at the lowered No. 10/11 court."""

import struct

from huashan_court import runs
from huashan_pages import _entry_cuts, _page

# Entry 2 faces the cycle bays. Entries 3 and 4 face one another across
# the west court. Keep entry 1 and its flight on the other side of No. 10.
HOST = "campus.plot.614119150"
ENTRIES = {(HOST, f"entry-{i}") for i in (2, 3, 4)}

# Each run is (chunk, first face, face count) in the pinned R74 archive.
# Include the *entire* pair of detached support strips running along each
# wall. A colour search limited to the stair footprints cuts the strips
# through the middle of their quads, leaving the ends hanging in the air.
LANDINGS = (
    (97, "7997b193e9d3e16b", ((15, 1076, 12), (19, 2800, 64))),
    (764, "f92904fc2bd4b1c9", ((55, 3, 56), (60, 2, 168))),
    (765, "0a5fc38b4a1f8d2f", ((39, 0, 132),)),
    (796, "c6ab8e51e1182133", ((0, 0, 24),)),
    (
        2186,
        "42be8accc2590f6b",
        (
            (35, 0, 10),
            (38, 0, 14),
            (45, 0, 12),
            (52, 0, 14),
            (59, 0, 20),
        ),
    ),
    (2187, "c7247c939c0ba85e", ((16, 0, 38),)),
    (2213, "dc97f3952ada474d", ((0, 0, 14),)),
)


def _merge(row, spans):
    faces = {i for a, n in row["drop"] + spans for i in range(a, a + n)}
    if faces and (min(faces) < 0 or max(faces) >= row["faces"]):
        raise ValueError("10、11 栋门阶分片范围有变")
    row["drop"] = runs(faces)
    if "lower" in row:
        row["lower"] = [v for v in row["lower"] if v[0] // 3 not in faces]


def install(site, placement, scene):
    """Drop native treads, side walls, continuous strip footings and their contacts."""
    atlas = site.world["atlas"]
    masks, _ = _entry_cuts(site, atlas, *scene.arch, ENTRIES)
    # These two wall-ground pages contain the original facade first, then
    # the freestanding foundation and the side pieces of the approach steps.
    if (
        atlas["contact"]["sha256"]
        != "ace3d87bafe448da4038c346078cdb255c5dc60791b66d6b9aea1290c7592236"
    ):
        raise ValueError("10、11 栋门阶碰撞底图有变")
    masks.extend(
        (
            {"id": "surface.wall-ground.-33.-11", "faces": 119, "drop": [[5, 114]]},
            {"id": "surface.wall-ground.-33.-10", "faces": 85, "drop": [[3, 82]]},
        )
    )
    physical = {r["id"]: r for r in placement["physical"]}
    for mask in masks:
        key = mask["id"]
        if key not in physical:
            physical[key] = mask
            placement["physical"].append(mask)
        else:
            if physical[key]["faces"] != mask["faces"]:
                raise ValueError("10、11 栋门阶碰撞分片有变")
            _merge(physical[key], mask["drop"])

    render = {(r["page"], r["chunk"]): r for r in placement["render"]}
    for index, digest, spans in LANDINGS:
        row = atlas["pages"][index]
        if row[11] != digest:
            raise ValueError("10、11 栋门阶原图页有变")
        chunks, _ = _page(site, row)
        for slot, start, count in spans:
            key = digest, slot
            fragment = sum(c[0] for c in chunks[:slot])
            n = chunks[slot][0]
            if key not in render:
                render[key] = {
                    "page": digest,
                    "chunk": slot,
                    "fragment": fragment,
                    "faces": n,
                    "drop": [],
                    "lower": [],
                }
                placement["render"].append(render[key])
            record = render[key]
            if (record["fragment"], record["faces"]) != (fragment, n):
                raise ValueError("10、11 栋门阶图页索引有变")
            _merge(record, [[start, count]])

    # The upper facade follows the survey chord from y=339.991 to 340.224.
    # Close the narrow gap over the straight lower gallery and cap both
    # ends of the new wall without extending into the lean-to.
    trim = "e3dfd2"
    scene.box((-1035.42, 340.047, 5.81), (28.85, 0.207, 0.093), trim)
    for x in (-1049.794, -1021.028):
        scene.box((x, 339.994, 2.099), (0.153, 0.32, 7.421), trim)


def _piers(chunks):
    # Stop the original 15 x 18 cm uprights inside the first gallery
    # slab (8.61..8.97 m). Its ground floor now has its own solid facade.
    buf = bytearray(chunks[12])
    feet = 0
    for j, (x, h, z) in enumerate(struct.iter_unpack("<3f", chunks[12])):
        if h >= 5.75 or chunks[14][j * 4 : j * 4 + 4] != b"\xe9\xe0\xcc\xff":
            continue
        if (
            299.6 < -z < 300.08
            or x < -1018
            and (314.34 < -z < 314.65 or 327.25 < -z < 327.65 or 341.1 < -z < 341.50)
        ):
            struct.pack_into("<f", buf, j * 12 + 4, 8.67)
            feet += 1
    if feet != 28 * 12:
        raise ValueError("10、11 栋外廊柱脚位置有变")

    # Keep the original plinth east of the cycle bays. The western part
    # would project through the new windows by as much as 12.7 cm.
    wall = memoryview(chunks[15])[16245 * 6 : 16247 * 6].cast("H")
    west = 0
    for k in set(wall):
        x, h, z = struct.unpack_from("<3f", buf, k * 12)
        if abs(x + 1049.836) < 0.002 and abs(z + 339.991) < 0.002:
            struct.pack_into("<3f", buf, k * 12, -1021.07, h, -340.127)
            west += 1
    if west != 2:
        raise ValueError("11 栋北面墙脚位置有变")
    chunks[12] = buf


def mesh(doc, chunks):
    """Retire only the corresponding doors and canopies on the solid brick facade."""
    node = doc["nodes"][3]
    if node["name"] != "hscourts-614119150-0":
        raise ValueError("10、11 栋侧门所在模型有变")
    faces = chunks[15]
    for first, end, x0, x1, north0, north1 in (
        (6802, 6908, -1028.85, -1025.10, 340.03, 341.94),
        (6908, 7010, -1032.76, -1029.50, 326.85, 328.76),
        (7010, 7112, -1028.97, -1025.72, 313.16, 315.07),
    ):
        door = faces[6 * first : 6 * end]
        if len(door) != 6 * (end - first):
            raise ValueError("10、11 栋门廊面数有变")
        for k in set(memoryview(door).cast("H")):
            x, h, z = struct.unpack_from("<3f", chunks[12], k * 12)
            if not (x0 < x < x1 and north0 < -z < north1 and 5.80 < h < 8.59):
                raise ValueError("10、11 栋侧门定位有变")
    _piers(chunks)
    chunks[15] = faces[: 6802 * 6] + faces[7112 * 6 :]
    doc["accessors"][15]["count"] = len(chunks[15]) // 2
    node["extras"]["sourceSpans"][0][1] = len(chunks[15]) // 6
    return (len(chunks[15]) - len(faces)) // 6
