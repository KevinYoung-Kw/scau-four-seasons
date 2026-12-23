# SPDX-License-Identifier: MIT
"""Retire the generated side entrance overlapping No. 9's parcel arcade."""

import struct

from huashan_court import runs
from huashan_pages import _entry_cuts, _page

ENTRY = "architecture-entry-4-614119148"

# The paving, risers and base of this one stair span three detail levels.
# Entry 5 shares both of the larger chunks. Keep its intervening faces.
STAIR = (
    (115, "7aefdfa1867f9dff", 11, ((388, 10), (408, 2))),
    (796, "c6ab8e51e1182133", 46, ((0, 56),)),
    (2244, "cc6d33b1fcbe116d", 0, ((0, 12),)),
)


def _merge(record, cuts):
    cuts.update(i for a, count in record["drop"] for i in range(a, a + count))
    record["drop"] = runs(cuts)


def install(site, placement, scene):
    """Remove the old landing, three treads and their supporting side walls."""
    atlas = site.world["atlas"]
    masks, _ = _entry_cuts(
        site, atlas, *scene.arch, {("campus.plot.614119148", "entry-4")}
    )
    # The side walls share a contact tile with the long north facade.
    for cut in masks:
        record = next((r for r in placement["physical"] if r["id"] == cut["id"]), None)
        if record is None:
            placement["physical"].append(cut)
        else:
            if record["faces"] != cut["faces"]:
                raise ValueError("9 栋门阶碰撞分片有变")
            _merge(record, {i for a, count in cut["drop"] for i in range(a, a + count)})

    for index, digest, slot, spans in STAIR:
        row = atlas["pages"][index]
        if row[11] != digest:
            raise ValueError("9 栋门阶原图页有变")
        chunks, _ = _page(site, row)
        n = chunks[slot][0]
        first = sum(c[0] for c in chunks[:slot])
        record = next(
            (
                r
                for r in placement["render"]
                if r["page"] == digest and r["chunk"] == slot
            ),
            None,
        )
        if record is None:
            record = {
                "page": digest,
                "chunk": slot,
                "fragment": first,
                "faces": n,
                "drop": [],
                "lower": [],
            }
            placement["render"].append(record)
        if (record["fragment"], record["faces"]) != (first, n):
            raise ValueError("9 栋门阶图页索引有变")
        faces = {i for a, count in spans for i in range(a, a + count)}
        _merge(record, faces)


def mesh(doc, chunks):
    """Remove the door, glass, handles and canopy as one original GLB assembly."""
    node = doc["nodes"][1]
    if node["name"] != "hscourts-614119148-0":
        raise ValueError("9 栋门阶所属楼层有变")
    # Independent entrance quads occupy the range between doors 3 and 5.
    # The other primitive contains the windows and all the gallery uprights.
    faces = chunks[7]
    start, end = 4938 * 6, 5040 * 6
    door = faces[start:end]
    if len(door) != end - start:
        raise ValueError("9 栋北门面数有变")
    for j in set(memoryview(door).cast("H")):
        x, h, z = struct.unpack_from("<3f", chunks[4], j * 12)
        if not (-990.75 < x < -987.52 and -284.74 < z < -282.87 and 3.94 < h < 6.71):
            raise ValueError("9 栋北门定位有变")
    chunks[7] = faces[:start] + faces[end:]
    doc["accessors"][7]["count"] = len(chunks[7]) // 2
    node["extras"]["sourceSpans"][0][1] = len(chunks[7]) // 6
    return -(len(door) // 6)
