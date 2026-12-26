# SPDX-License-Identifier: GPL-3.0-only
"""Refine only the small set of soil fans that still bridge a convexity.

The regular runtime fan uses thirds along its shared edges. Predict its
remaining error in the authoring job. On a steep fold, split a pair of
incident triangles together; untouched edges and source triangle IDs remain
intact. Keep the refinement in the existing signed seam format.
"""

from itertools import pairwise

import numpy as np

from grade_breaks import include_breaks

LIMIT_M = 0.07


def target_faces(a, b, center_error, mask, flagged, expected):
    center = a.mean(1)
    center[:, 1] = expected(center)

    def offset(p):
        return abs(p[..., 1] - expected(p))

    worst = np.zeros(len(a))
    for side in range(3):
        u, w = a[:, side], b[:, side]
        first, second = (2 * u + w) / 3, (u + 2 * w) / 3
        first[:, 1] = expected(first)
        second[:, 1] = expected(second)
        level = np.where(
            (mask & (1 << side)) > 0,
            np.maximum.reduce(
                [
                    offset((u + first + center) / 3),
                    offset((first + second + center) / 3),
                    offset((second + w + center) / 3),
                ]
            ),
            offset((u + w + center) / 3),
        )
        worst = np.maximum(worst, level)
    peak = np.where(flagged, worst, center_error)
    # A chord can cross a dip entirely between the centroid and the
    # endpoint. Test unsplit sides as well. Do not count a long chord that
    # will already be replaced by two samples in the regular fan.
    for t in (0.25, 0.5, 0.75):
        off = offset(a * (1 - t) + b * t)
        off = np.where((mask[:, None] & (1 << np.arange(3))) == 0, off, 0)
        peak = np.maximum(peak, off.max(1) * 0.65)
    return peak


def pair_keys(v):
    # Compare horizontal identity first. A 1mm and a 2mm page can round
    # the very same Y differently. Verify the vertical coincidence below.
    p = (v[..., 0] << 32) + (v[..., 2] + 2000000)
    _, inverse = np.unique(p, return_inverse=True)
    head = inverse.reshape((-1, 3))
    tail = np.roll(head, -1, axis=1)
    return (np.minimum(head, tail) << 32) | np.maximum(head, tail)


def coarse(starts, flagged, mask, owners, sample):
    # Evaluate the same 2mm world lattice as soilFans.ts. Move only a
    # newly inserted point. The existing edges must meet their neighbours.
    faces = []
    parent = []
    inserted = []
    for k in owners:
        t = starts[k]
        if not flagged[k]:
            faces.append(t)
            inserted.append([False] * 3)
            parent.append(k)
            continue
        center = t.mean(0)
        for i, u in enumerate(t):
            w = t[(i + 1) % 3]
            rope = [u, (2 * u + w) / 3, (u + 2 * w) / 3, w] if mask[k] & (1 << i) else [u, w]
            for j, (first, last) in enumerate(pairwise(rope)):
                faces.append([first, last, center])
                inserted.append([j > 0, j < len(rope) - 2, True])
                parent.append(k)
    result = np.asarray(faces, dtype=float)
    inserted = np.asarray(inserted)
    result[inserted] = sample(result[inserted])
    return np.rint(result).astype(np.int64), np.asarray(parent)


def winding(triangles):
    u = triangles[:, 1] - triangles[:, 0]
    v = triangles[:, 2] - triangles[:, 0]
    return u[:, 2] * v[:, 0] - u[:, 0] * v[:, 2]


def viable(patch):
    span = np.linalg.norm(np.diff(patch[:, [0, 1, 2, 0], ::2], axis=1), axis=2).max(1)
    return np.all(winding(patch) >= np.maximum(1000, span * 6))


def diagonals(tri, owner, ix, iy, x, y, valid, maximum, t, sample):
    """Try the other diagonal *inside one source face* before adding vertices.

    Both endpoints must agree in all axes. The two replacement windings
    reject a concave face, zero-area fold or a quantised sliver. Nothing
    on the outside of the quadrilateral changes, including the source ID.
    """
    rows = np.flatnonzero(valid & (owner[ix] == owner[iy]) & (maximum > 50))
    if not len(rows):
        return set()
    a, b = ix[rows], iy[rows]
    i, j = x[rows], y[rows]
    p, q = tri[a, i], tri[a, (i + 1) % 3]
    w, z = tri[a, (i + 2) % 3], tri[b, (j + 2) % 3]
    match = (p == tri[b, (j + 1) % 3]).all(1) & (q == tri[b, j]).all(1)
    edge = w[:, None, :] + t[None, :, None] * (z - w)[:, None, :]
    error = abs(edge[:, :, 1] - sample(edge)[:, :, 1]).max(1)
    improvement = maximum[rows] - error
    shorter = np.sum((z - w)[:, ::2] ** 2, axis=1) < np.sum((p - q)[:, ::2] ** 2, axis=1) * 1.2
    candidates = match & shorter & (improvement > 8) & (error < maximum[rows] * 0.8)
    busy = set()
    for k in np.argsort(-improvement, kind="stable"):
        if not candidates[k] or a[k] in busy or b[k] in busy:
            continue
        patch = np.array([[w[k], p[k], z[k]], [w[k], z[k], q[k]]])
        if viable(patch):
            tri[a[k]], tri[b[k]] = patch
            busy.update((a[k], b[k]))
    return busy


def refine(a, b, usable, ids, mask, flagged, center_err, chunks, frames, expected, active):
    def sample(raw):
        u = np.floor(raw * 0.5 + 0.5) * 0.002
        u[..., 1] = np.floor(expected(u) * 500 + 0.5) * 0.002
        return np.rint(u * 1000).astype(np.int64)

    if not np.any(usable & active):
        return {"changed": 0, "pairs": 0}, {}
    peak = target_faces(a, b, center_err, mask, flagged, expected)
    mm = np.rint(a * 1000).astype(np.int64)
    patch, parent = coarse(mm, flagged, mask, np.flatnonzero(usable & active), sample)
    include_breaks(peak, patch, parent, expected)
    peak[~active] = 0
    coarse_ids = (peak > LIMIT_M) & usable
    if not np.any(coarse_ids):
        return {"changed": 0, "pairs": 0}, {}
    edges = pair_keys(mm)
    neighbors = np.isin(edges, edges[coarse_ids]).any(axis=1)
    # Keep all incident faces when counting border hits. An uneditable
    # third triangle must still prevent a two-sided split.
    chosen = np.flatnonzero(neighbors)

    flipped = set()
    tri, owner = coarse(mm, flagged, mask, chosen, sample)
    initial = np.bincount(owner, minlength=len(mm))
    remaining = initial.copy()
    blocked = 0
    pairs = 0
    for _ in range(10):
        # Every candidate has to be a unique reversed incidence, on the
        # same grade. Protect cuts, masks and open material boundaries.
        keys = pair_keys(tri).ravel()
        order = np.argsort(keys, kind="stable")
        values = keys[order]
        first = np.flatnonzero(
            (values[:-1] == values[1:])
            & np.r_[True, values[1:-1] != values[:-2]]
            & np.r_[values[1:-1] != values[2:], True]
        )
        if not len(first):
            break
        lhs, rhs = order[first], order[first + 1]
        ix, iy = lhs // 3, rhs // 3
        x, y = lhs % 3, rhs % 3
        p, q = tri[ix, x], tri[ix, (x + 1) % 3]
        opp_p, opp_q = tri[iy, (y + 1) % 3], tri[iy, y]
        valid = (ix != iy) & (np.abs(p[:, 1] - opp_p[:, 1]) <= 1) & (np.abs(q[:, 1] - opp_q[:, 1]) <= 1)
        valid &= (p[:, ::2] == opp_p[:, ::2]).all(1) & (q[:, ::2] == opp_q[:, ::2]).all(1)
        valid &= usable[owner[ix]] & usable[owner[iy]]
        # A neighbour can force a split on a previously flat source. Its
        # new internal chords can cross a grade break even if the original
        # triangle passed. Revisit just these interiors. Do not propagate
        # the operation across a second boundary.
        left_owner, right_owner = owner[ix], owner[iy]
        internal = (left_owner == right_owner) & (remaining[left_owner] > initial[left_owner])
        valid &= internal | (np.maximum(peak[left_owner], peak[right_owner]) > LIMIT_M)
        valid &= np.sum((p[:, ::2] - q[:, ::2]) ** 2, axis=1) > 350**2
        if not valid.any():
            break
        # Prefer a grade break to another uniform split. Both additional
        # vertices are common to the two parents and keep their odd counts.
        t = np.arange(1, 8) / 8
        edge = p[:, None, :] + t[None, :, None] * (q - p)[:, None, :]
        ground = sample(edge)
        error = abs(edge[:, :, 1] - ground[:, :, 1])
        maximum = error.max(1)
        swapped = diagonals(tri, owner, ix, iy, x, y, valid, maximum, t, sample)
        if swapped:
            touched = list(swapped)
            flipped.update(owner[touched])
            valid &= ~np.isin(ix, touched) & ~np.isin(iy, touched)
        # Do not densify the neighbour unless a new chord really fails.
        limit = np.where(internal & (peak[left_owner] <= LIMIT_M), LIMIT_M * 1000, 45)
        selected = np.flatnonzero(valid & (maximum > limit))
        if not len(selected):
            if swapped:
                continue
            break
        # Prioritise error times length. A long chord constrains both
        # neighbours more than a very short edge with the same error.
        weight = maximum * np.linalg.norm((p - q)[:, ::2], axis=1)
        order = selected[np.argsort(-weight[selected], kind="stable")]
        busy = set()
        pieces = []
        hosts = []
        for j in order:
            one, two = ix[j], iy[j]
            if one in busy or two in busy:
                continue
            left, right = owner[one], owner[two]
            if remaining[left] >= 45 or remaining[right] >= 45:
                continue
            # Balanced subdivisions avoid clustering extra vertices
            # near either endpoint at an abrupt change in grade.
            r, s = ground[j, [2, 4]]
            u, v = p[j], q[j]
            w = tri[one, (x[j] + 2) % 3]
            z = tri[two, (y[j] + 2) % 3]
            # Preserve the original terminal vertices on both sides.
            patch = np.array([[u, r, w], [r, s, w], [s, v, w], [opp_q[j], s, z], [s, r, z], [r, opp_p[j], z]])
            # Thin old cuts can accept a split as long as it cannot create
            # a sliver on the 2 mm lattice. Reject a fold or a tiny area.
            if not viable(patch):
                blocked += 1
                continue
            pieces.extend(patch)
            hosts.extend((left, left, left, right, right, right))
            busy.update((one, two))
            remaining[left] += 2
            remaining[right] += 2
            pairs += 1
        if not busy:
            if swapped:
                continue
            break
        keep = np.ones(len(tri), bool)
        keep[list(busy)] = False
        tri = np.concatenate((tri[keep], pieces))
        owner = np.concatenate((owner[keep], hosts))
    changed = np.union1d(np.flatnonzero(remaining > initial), np.asarray(list(flipped), dtype=int))
    result = {}
    for k in changed:
        raw = ids[k]
        page = chunks[raw]
        _, x, y, z, q, _, _ = frames[page]
        points = tri[owner == k]
        local = np.rint((points * 0.001 - [x, y, z]) / q).astype(np.int64)
        if (
            len(local) % 2 != 1
            or len(local) > 127
            or np.max(abs(local)) > 32767
            or np.min(winding(local)) <= 0
            or np.max(abs((local * q + [x, y, z]) * 1000 - points)) > 0.01
        ):
            raise ValueError("unrepresentable adaptive fan")
        result[k] = local
        flagged[k] = False
    return {
        "changed": len(changed),
        "flipped": len(flipped),
        "pairs": pairs,
        "thin": blocked,
        "targets": int(coarse_ids.sum()),
    }, result
