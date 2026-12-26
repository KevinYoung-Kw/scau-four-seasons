# SPDX-License-Identifier: GPL-3.0-only
"""Vertical clearance for a paved junction over a refined terrain fan.

The projection of two triangles intersects in a convex polygon. Their
height difference is affine there, so its maximum occurs at a vertex.
Solve in that intersection, including narrow wedges between grid samples.
"""

import numpy as np
import shapely as sh
from review_plantings import planes


def graded(part, changes):
    xyz = part.positions().copy()
    if changes and "retired" in changes:
        n, total = changes["retired"]
        if total != len(part.index) or not 0 < n < total or changes["rows"]:
            raise ValueError("changed legacy road")
        p = xyz[part.index]
        p[:n, 1:] = p[:n, :1]
        return p
    if changes:
        rows = np.asarray(changes["rows"])
        if (
            part.node["name"] != changes["part"]
            or len(xyz) != changes["vertices"]
            or np.max(abs(xyz[rows[:, 0]] * 1000 - rows[:, 1:4])) > 0.501
        ):
            raise ValueError("different street primitive")
        xyz[rows[:, 0], 1] = rows[:, 4] * 0.001
        if "weld" in changes:
            seam = np.asarray(changes["weld"])
            idx = seam[:, 0]
            if np.max(abs(xyz[idx] * 1000 - seam[:, 1:4])) > 0.501:
                raise ValueError("different bank seam")
            xyz[idx] = seam[:, 4:] * 1e-6
    return xyz[part.index]


def decks(course, parts):
    changes = {p["part"]: p for p in parts}
    mesh = graded(course.part, changes.get(course.source["part"]))
    road = course.source
    surfaces = [
        mesh[first : first + count * 16]
        for first, count in [road["tieIn"], *road["ribbons"][:3]]
    ]
    e = course.entrance
    foot = graded(course.ramp, changes.get(e["part"]))[e["first"] : e["end"] - 50]
    upward = np.cross(foot[:, 1] - foot[:, 0], foot[:, 2] - foot[:, 0])[:, 1] > 0.000001
    return np.concatenate(surfaces), foot[upward]


def constraints(paving, soil):
    a, b = sh.polygons(paving[:, :, ::2]), sh.polygons(soil[:, :, ::2])
    i, j = sh.STRtree(b).query(a, predicate="intersects")
    cells = sh.intersection(a[i], b[j])
    ok = sh.area(cells) > 1e-10
    xz, k = sh.get_coordinates(cells[ok], return_index=True)
    i, j = i[ok][k], j[ok][k]
    diff = planes(soil)[j] - planes(paving)[i]
    dz = (np.c_[xz, np.ones(len(xz))] * diff).sum(1)
    return xz, dz, j


def lower(paving, tri, unchanged, limit):
    """Distribute the required clearance onto *new* vertices only.

    The original terrain corners stay put. Use the minimum norm vertical
    shift for each contact, taking the largest drop for shared copies. This
    keeps the entire patch continuous without trimming holes in the turf.
    """
    xz, delta, j = constraints(paving, tri)
    take = (delta > -0.008) & (xz[:, 0] <= limit)
    xz, delta, j = xz[take], delta[take], j[take]
    mm = np.rint(tri.reshape(-1, 3) * 1000).astype(int)
    unique, keys = np.unique(mm, axis=0, return_inverse=True)
    index = keys.reshape(-1, 3)[j]
    movable = np.array([tuple(q[::2]) not in unchanged for q in unique])
    t = tri[j][:, :, [0, 2]]
    uv = np.einsum("nk,nkj->nj", xz - t[:, 0], np.linalg.inv(t[:, 1:] - t[:, :1]))
    weights = np.column_stack([1 - uv.sum(1), uv]).clip(0, 1) * movable[index]
    length = (weights**2).sum(1)
    if np.any(length < 1e-6):
        raise ValueError("interference at a protected street corner")
    required = (delta + 0.008)[:, None] * weights / length[:, None]
    drop = np.zeros(len(unique))
    np.maximum.at(drop, index.ravel(), required.ravel())
    changes = np.ceil(drop * 500) * 2
    if changes.max(initial=0) > 160:
        raise ValueError("unbounded street interference")
    mm[:, 1] -= changes[keys.ravel()].astype(int)
    adjusted = mm.reshape(tri.shape) * 0.001
    return adjusted, {
        "vertices": int(np.count_nonzero(changes)),
        "peakMM": int(changes.max(initial=0)),
        "constraints": len(delta),
    }


def tuck(course, parts, surface, slots, rooted):
    """Work only on newly tessellated grass in the verified source blocks."""
    groups = []
    old = set()
    references = []
    for i, local in rooted.items():
        k = surface.raw[slots[i]]
        owner = surface.chunks[k]
        if owner not in surface.west_blocks:
            continue
        _, x, y, z, q, *_ = surface.frames[owner]
        old.update(
            map(
                tuple,
                np.rint(surface.v["p"][k].astype(float)[:, ::2] * 1000).astype(int),
            )
        )
        if surface.v["ink"][k, 3] != 4:
            raise ValueError("street grade entered a different material")
        groups.append(local * q + [x, y, z])
        references.append((i, k, len(local)))
    if not groups:
        raise ValueError("no visible west bank")
    working = np.concatenate(groups)
    cross = np.cross(working[:, 1] - working[:, 0], working[:, 2] - working[:, 0])
    if np.any(cross[:, 1] <= 0.00001):
        raise ValueError("unexpected terrain orientation")
    paving = np.concatenate(decks(course, parts))
    result, record = lower(paving, working, old, course.entrance["landing"][-1][0])
    start = 0
    for i, k, n in references:
        rooted[i] = surface.local(k, result[start : start + n])
        start += n
    return record


def corner(course, parts, surface, blocks, flags, protected):
    """The outside corner of the apron also shares a turf fan.
    Only its two soil owners may move. The door and retaining wall
    have their own vertices at the same XZ on different storeys.
    """
    detail = course.recipe["sillGrass"]
    (owner,) = [k for k, r in enumerate(blocks) if r[:5] == detail["fragment"]]
    _, _x, _y, _z, q, _, installed = surface.frames[owner]
    if q != 0.002 or installed or blocks[owner][0] in protected:
        raise ValueError("unavailable sill corner")
    old = np.array(detail["sharedMM"])
    k = np.flatnonzero(surface.chunks == owner)
    pts = surface.v["p"][k].astype(float)
    i, _j = np.nonzero((np.rint(pts * 1000) == old).all(2))
    keys = k[i]
    ids = surface.ordinal[keys].tolist()
    if (
        ids != detail["parents"]
        or any(v in flags for v in keys)
        or np.any(surface.v["ink"][keys, 3] != 4)
        or set(ids) & {r[0] for r in surface.repairs[owner]}
    ):
        raise ValueError("shared corner at a different threshold")
    tri = pts[i]
    paving = decks(course, parts)[1]
    fixed = {
        tuple(t) for t in np.rint(tri[:, :, ::2].reshape(-1, 2) * 1000).astype(int)
    }
    fixed.remove(tuple(old[::2]))
    revised, receipt = lower(paving, tri, fixed, np.inf)
    if (
        receipt["vertices"] != 1
        or receipt["peakMM"] > 40
        or constraints(paving, revised)[1].max() > -0.0079
    ):
        raise ValueError("incompatible door sill")
    for v, source, target in zip(keys, tri, revised, strict=True):
        surface.repairs[owner].append(
            [
                int(surface.ordinal[v]),
                surface.local(v, source).ravel().tolist(),
                surface.local(v, target).ravel().tolist(),
            ]
        )
    return receipt


def fit_toe(course, junction, faces, ids, levels):
    """Set clearances at the actual intersection with the diagonal lane.

    A uniform vertical offset leaves an 11 cm divot on one side. Solve
    only the interfering top vertices. Move all copies of each corner
    together, including the matching bottom edge of the existing skirt.
    """
    paving = decks(course, [junction])[0]
    xyz = course.ramp.positions().copy()
    xyz[ids, 1] = np.round(levels, 3)
    mesh = xyz[faces]
    upper = np.cross(mesh[:, 1] - mesh[:, 0], mesh[:, 2] - mesh[:, 0])[:, 1] > 0.000001
    adjusted, _ = lower(paving, mesh[upper], set(), np.inf)
    adjusted[:, :, ::2] = mesh[upper][:, :, ::2]
    if constraints(paving, adjusted)[1].max() > -0.007:
        raise ValueError("footway protrudes through the road")
    heights = {tuple(q[::2]): q[1] for q in adjusted.reshape(-1, 3)}
    return np.array([heights.get(tuple(p[::2]), p[1]) for p in xyz[ids]])
