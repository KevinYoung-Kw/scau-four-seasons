# SPDX-License-Identifier: GPL-3.0-only
"""Close the Xiyuan corner against the original WSP shore, not a second lawn."""

from hashlib import sha256

import numpy as np
import shapely as sh
from shore_strip import fill
from stitch import odd, signed
from street_clearance import graded
from west_course import ribbon


def corners(course, parts):
    patch = next(r for r in parts if r["part"] == course.source["part"])
    mesh = graded(course.part, patch)
    neck = ribbon(mesh, *course.source["tieIn"])
    street = ribbon(mesh, *course.source["ribbons"][0])
    row = np.concatenate([neck[:-1], street])
    if not np.array_equal(neck[-1], street[0]):
        raise ValueError("detached approach at the western turn")
    # Extend the turf a few cm below the road edge. Beyond the open
    # turn there is a kerb with its own thickness and vertical skirt.
    edge = row[:29, 0].copy()
    pad = np.where(np.arange(len(edge)) < 12, 0.046, -0.065)
    edge[:, ::2] += (row[:29, 4, ::2] - edge[:, ::2]) * (pad[:, None] / 3.7)
    edge[:, 1] -= 0.010
    apron = mesh[:278].reshape(-1, 3)
    border = apron[apron[:, 2] == -399.0]
    start = border[np.argmin(border[:, 0])]
    ring = neck[0]
    end = ring[3] + (ring[4] - ring[3]) * (
        (start[2] - ring[3, 2]) / (ring[4, 2] - ring[3, 2])
    )
    if not (
        np.allclose(start[::2], [-1135, -399]) and ring[3, 2] > end[2] > ring[4, 2]
    ):
        raise ValueError("changed concrete edge")
    return edge, start, end, ring


def patch(course, parts, capture, grade, surface, blocks, repairs, flags, protected):
    recipe = course.recipe["turn"]
    (block,) = [k for k, r in enumerate(blocks) if r[:5] == recipe["fragment"]]
    page, _chunk, _, _, count, _ = blocks[block]
    _, x, y, z, q, original, installed = surface.frames[block]
    if q != 0.002 or count != original or installed or page in protected:
        raise ValueError("unavailable western bank")
    origin = np.array([x, y, z])

    def local(v):
        return np.rint((np.asarray(v) - origin) / q).astype(int)

    def metres(v):
        return np.asarray(v) * q + origin

    keys = recipe["sourceFaces"]
    cells = np.flatnonzero(surface.chunks == block)
    lookup = {int(surface.ordinal[i]): int(i) for i in cells}
    ids = [lookup[k] for k in keys]
    existing = {r[0]: r for r in repairs[block]}
    if len(lookup) != len(cells) or set(existing) & set(keys) or set(ids) & flags:
        raise ValueError("existing edit owns a junction corner")
    data = surface.v[ids]
    tag = sha256(
        np.rint(data["p"].astype(float) * 1000).astype("<i4").tobytes()
        + data["ink"].tobytes()
    ).hexdigest()
    if tag != recipe["survey"]:
        raise ValueError("changed WSP street controls")
    old = dict(zip(keys, local(data["p"].astype(float)), strict=True))

    def emit(k, triangles):
        if not triangles or not odd(triangles) or len(triangles) > 127:
            raise ValueError("invalid corner face count")
        group = np.array(triangles)
        if abs(group).max() > 32767 or min(map(signed, group)) <= 0:
            raise ValueError("folded bank or overflow")
        repairs[block].append([k, old[k].ravel().tolist(), group.ravel().tolist()])

    edge, apron, end, ring = corners(course, parts)
    rim = local(edge)
    # Match the already displaced end of face 8, whose other two edges
    # belong to the previous grass fan. Keep those shared corners intact.
    last = np.array(existing[8][2]).reshape(-1, 3)
    terminal = last[last[:, 0].argmax()]
    if np.linalg.norm(metres(terminal) - edge[-1]) > 0.20:
        raise ValueError("gap before the next shore")
    a, corner, _ = old[106]
    for k in (0, 2, 3):
        t = old[k].copy()
        if not np.array_equal(t[2], old[1][2]):
            raise ValueError("lost west boundary")
        t[2] = a
        emit(k, [t])

    # Preserve the original shore and its lower crest. Subdivide only the
    # upper band. Lock profiles to the real throat and kerb vertices.
    low = np.array(
        [
            a,
            old[1][0],
            old[18][2],
            old[20][1],
            old[4][1],
            old[4][2],
            old[6][1],
            old[9][0],
            terminal,
        ]
    )
    high = np.vstack([a, corner, rim, terminal])
    outline = np.vstack((low, high[-2:0:-1]))
    domain = sh.Polygon(outline[:, ::2])
    points = fill(outline)
    # Bind descendants to the nearest original material family without
    # changing neighbouring face addresses or the size of the parent list.
    group = recipe["grass"]
    centers = np.array([old[k].mean(0) for k in group])
    buckets = {k: [] for k in group}
    for p in points:
        k = group[np.argmin(np.linalg.norm(centers - p.mean(0), axis=1))]
        buckets[k].append(p)
    for k, items in buckets.items():
        if not items:
            key = max(buckets, key=lambda v: len(buckets[v]))
            others = buckets[key]
            if len(others) < 2:
                raise ValueError("too few street faces")
            j = np.argmin([np.linalg.norm(p.mean(0) - old[k].mean(0)) for p in others])
            items.append(others.pop(j))
    for k, items in buckets.items():
        emit(k, items)

    # The existing paving ends at a diagonal. Continue its palette around
    # the short open return as far as the first complete concrete strip.
    fan = fill([local(apron), corner, rim[0], *local(ring[:4]), local(end)])
    from street_front import patches

    addition, turf, frontage = patches(course, parts, grade)
    emit(104, [old[104], *fan, *local(addition * 0.002)])
    key = course.recipe["frontage"]["parent"]
    emit(key, [old[key], *local(turf * 0.002)])

    trees = np.fromfile(capture / "forest.f32", "<f4").reshape(-1, 6)
    t = trees[recipe["stem"], :3].astype(float)
    if (
        abs(t * 100 - recipe["baseCM"]).max() > 0.01
        or abs(grade(t[None])[0] - t[1]) > 0.04
    ):
        raise ValueError("different lower-bank root")
    centre = local(t)
    root = [
        np.stack([p, r, centre]) for p, r in zip(old[15], np.roll(old[15], -1, axis=0))
    ]
    if min(map(signed, root)) <= 0 or sum(map(signed, root)) != signed(old[15]):
        raise ValueError("tree not on the recorded bank")
    emit(15, root)
    area = sum(signed(t) for t in points) * 0.5
    if abs(area - domain.area) > 0.01 or not domain.is_valid:
        raise ValueError("overlapping bank")
    return {
        "frontage": frontage,
        "parents": len(group) + 6,
        "crest": len(high),
        "areaM2": round(area * q * q, 4),
        "tree": recipe["stem"],
        "landingM2": round(sum(map(signed, fan)) * 0.5 * q * q, 4),
    }
