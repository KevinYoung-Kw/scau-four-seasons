# SPDX-License-Identifier: GPL-3.0-only
"""Fit the documented lawn bands to the same cuts as the walking surface.

A root can stand on a steep bend with a narrow strip of paving immediately
behind it. A centroid fan alone can push a sliver through the paving. Build
one profile per shared edge and fit the inside of each face independently.
Owners are restored after fitting. No new page, collider or runtime pass.
"""

from collections import defaultdict

import numpy as np
from scipy.spatial import Delaunay


def sample_edges(a, b):
    """Sorted interior breaks of the X, Z and X+Z half-metre lattice."""
    start = np.array([a[0], a[2], a[0] + a[2]])
    last = np.array([b[0], b[2], b[0] + b[2]])
    cuts = []
    for x, y in zip(start, last, strict=True):
        if abs(x - y) < 1.0e-6:
            continue
        steps = np.arange(np.floor(2 * min(x, y)) + 1, np.ceil(2 * max(x, y))) * 0.5
        cuts.extend((steps - x) / (y - x))
    length = np.linalg.norm((a - b)[::2])
    times = [0.0]
    for t in sorted(cuts):
        if min(t - times[-1], 1 - t) * length > 0.05:
            times.append(float(t))
    return np.asarray([*times, 1.0])


def boundary_bias(ground, corners, points, weights):
    # A low, locked outer corner can be on the water side of a bank.
    # Fade its offset towards *that corner* in barycentric coordinates.
    # Clipping to the low source plane across the whole adjacent face
    # creates a cliff along the high shared edge, even if both ends match.
    delta = corners[:, 1] - ground(corners)
    # Blend out a protected toe over a bounded slope. A 5 m triangle
    # should not carry a quay's 20 cm depression up to the tree line.
    # Barycentric weights vanish on the opposite edge, so a third corner
    # on the next face can never change a shared sample.
    distance = np.linalg.norm(points[:, None, ::2] - corners[None, :, ::2], axis=2)
    return np.sum(np.minimum(0.0, delta + 0.5 * distance) * weights, axis=1)


def profile(a, b, ground, tolerance=0.013):
    """Return paired knots on a common 2 mm lattice. Do not lift a low
    ledge onto a nearby road. A pronounced existing cut is an upper bound.
    """
    t = sample_edges(a, b)
    if len(t) <= 2:
        return []
    line = a + (b - a) * t[:, None]
    height = ground(line)
    height = height + boundary_bias(ground, line[[0, -1]], line, np.c_[1 - t, t])
    height[0], height[-1] = a[1], b[1]
    selected = []
    todo = [(0, len(t) - 1)]
    while todo and len(selected) < 14:
        i, j = todo.pop()
        if j <= i + 1:
            continue
        interval = t[i + 1 : j]
        h = height[i] + (height[j] - height[i]) * (interval - t[i]) / (t[j] - t[i])
        residual = abs(h - height[i + 1 : j])
        k = int(np.argmax(residual))
        if residual[k] < tolerance:
            continue
        at = k + i + 1
        selected.append(at)
        todo.extend([(i, at), (at, j)])
    out = []
    for i in sorted(selected):
        exact = line[i].copy()
        exact[1] = height[i]
        out.append(exact)
    if len(out) % 2:
        # A source owns an odd number of triangles (two children share
        # a pick ordinal). Add a balanced support on *both* sides rather
        # than leaving a T-junction when a lattice edge is indivisible.
        path = np.asarray([a, *out, b])
        k = int(np.argmax(np.linalg.norm(np.diff(path[:, ::2], axis=0), axis=1)))
        mid = (path[k] + path[k + 1]) * 0.5
        out.insert(k, mid)
    return out


def probes(t):
    lo = np.ceil(t.min(0)[::2] * 4)
    hi = np.floor(t.max(0)[::2] * 4)
    x, z = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
    points = np.column_stack((x.ravel(), z.ravel())) * 0.25
    v = t[:, ::2]
    uv = (points - v[0]) @ np.linalg.inv(v[1:] - v[0])
    w = np.c_[1 - uv.sum(1), uv]
    # Reject slivers next to a boundary: that profile belongs to both sides.
    edges = np.linalg.norm(v[[2, 0, 1]] - v[[1, 2, 0]], axis=1)
    distance = abs(np.linalg.det(v[1:] - v[0])) / edges
    # Keep 22 mm for quantisation. A wider inset omits narrow road-camber
    # breaks beside a path even when both edge heights are exact.
    return w[(w * distance).min(1) > 0.022] @ t


def inside(t, rim, ground, tolerance=0.03, *, metric=False, seeds=None):
    # Do all topology work before reducing samples to the page lattice.
    # Local coordinates avoid precision loss near the campus limits.
    p = np.asarray(rim, dtype=float)
    external = len(p)
    if seeds is not None:
        p = np.vstack((p, seeds))
    max_points = len(p) + 23
    candidates = probes(t)
    # On the campus lattice one edge can be 1000 times longer than the
    # last step. Work in dyadic barycentric coordinates, where all three
    # edges (u=0, v=0, u+v=1) are represented exactly. The rounded mesh is
    # always checked in world space before emission.
    basis = np.linalg.inv(t[1:, ::2] - t[0, ::2])

    def uv_space(samples):
        raw = (samples[:, ::2] - t[0, ::2]) @ basis
        return np.rint(raw * 2**27) / 2**27

    # On long and thin shoulder triangles a regular UV triangle can
    # turn into a near-vertical sliver. Keep dyadic collinearity but
    # choose each diagonal in the original street metric (X, -Z).
    matrix=np.rint((t[1:,::2]-t[0,::2])*[1000,-1000])

    def triangulation_space(samples):
        uv=uv_space(samples)
        return uv@matrix if metric else uv

    uv0 = uv_space(candidates)
    xz = triangulation_space(candidates)
    target = ground(candidates)
    target = target + boundary_bias(ground, t, candidates, np.c_[1 - uv0.sum(1), uv0])
    for _ in range(32):
        mesh = Delaunay(triangulation_space(p))
        if len(p) >= max_points or not len(candidates):
            break
        index = mesh.find_simplex(xz)
        if np.any(index < 0):
            raise ValueError("interior probe outside source triangle")
        m = mesh.transform[index]
        uv = np.einsum("ijk,ik->ij", m[:, :2, :], xz - m[:, 2, :])
        w = np.c_[uv, 1 - uv.sum(1)]
        projected = np.sum(p[mesh.simplices[index], 1] * w, axis=1)
        gap = abs(projected - target)
        k = int(np.argmax(gap))
        if gap[k] < tolerance:
            break
        new = candidates[k].copy()
        new[1] = target[k]
        p = np.vstack((p, new))
    sides = {tuple(sorted(v)) for v in mesh.convex_hull}
    if sides != {tuple(sorted((j, (j + 1) % external))) for j in range(external)}:
        raise ValueError("planting tessellation dropped a shared rim point")
    # CCW in barycentric coordinates has the same winding as the source.
    ids = mesh.simplices
    q = np.floor(p * 500 + 0.5) * 0.002
    # Three original terminal vertices must not be moved by rounding.
    for corner in t:
        matches = np.flatnonzero((p == corner).all(1))
        if len(matches) != 1:
            raise ValueError("missing planting corner")
        q[matches[0]] = corner
    result = q[ids]
    a, b, c = result.transpose(1, 0, 2)
    if np.any(np.cross(b - a, c - a)[:, 1] < 0.0001):
        raise ValueError("collapsed planting face")
    return result


def fit(surface, slots, focus, points, ground, dense=frozenset()):
    mm = np.rint(points * 1000).astype(np.int64)
    ab = points[:, 1] - points[:, 0]
    ac = points[:, 2] - points[:, 0]
    area = np.cross(ab, ac)[:, 1]
    length = np.linalg.norm((points - np.roll(points, 1, axis=1))[:, :, ::2], axis=2)
    usable = (area > 0.22) & (length.max(1) < 11) & (length.min(1) > 0.17)
    need = usable & focus
    if not need.any():
        return {}, {"faces": 0}
    from refine_soil import pair_keys

    keys = pair_keys(mm)
    incidents = defaultdict(list)
    for i, j in np.argwhere(np.isin(keys, keys[need])):
        incidents[keys[i, j]].append((i, j))
    owner = surface.chunks[surface.raw[slots]]
    cuts = {}
    active = set(np.flatnonzero(need))
    opened=getattr(surface,"open_bank",set())
    west=getattr(surface,"west_blocks",set())
    joins=0
    for pair in incidents.values():
        if len(pair)==1 and opened:
            (i,j),=pair
            a,b=mm[i,j],mm[i,(j+1)%3]
            if tuple(sorted((tuple(a),tuple(b)))) in opened:
                if not usable[i]:
                    raise ValueError("degenerate single-owner turf edge")
                cuts[i,j]=profile(a*.001,b*.001,ground,.009)
                joins+=1
                active.add(i)
        if len(pair) != 2:
            continue
        (i, j), (u, v) = pair
        if i == u or not usable[i] or not usable[u]:
            continue
        a, b = mm[i, j], mm[i, (j + 1) % 3]
        p, q = mm[u, (v + 1) % 3], mm[u, v]
        if not np.array_equal(a[::2], p[::2]) or not np.array_equal(b[::2], q[::2]):
            continue
        if abs(a[1] - p[1]) > 1 or abs(b[1] - q[1]) > 1:
            continue
        compact = owner[i] in dense or owner[u] in dense
        close=owner[i] in west or owner[u] in west
        knots = profile(a * 0.001, b * 0.001, ground, 0.026 if compact else 0.007 if close else 0.013)
        if knots:
            cuts[i, j] = knots
            cuts[u, v] = knots[::-1]
            active.update((i, u))
    if joins!=len(opened):
        raise ValueError(f"missing terminal verge profile {joins}/{len(opened)}")
    result = {}
    for i in sorted(active):
        t = mm[i] * 0.001
        rim = []
        for j in range(3):
            rim.append(t[j])
            rim.extend(cuts.get((i, j), []))
        local=owner[i] in west
        mesh = inside(t, rim, ground, 0.044 if owner[i] in dense else .014 if local else 0.03,metric=local)
        if len(mesh) > 1:
            orig = surface.raw[slots[i]]
            result[i] = surface.local(orig, mesh)
    # Fragments also hold earlier seam repairs. If a dense bank consumes
    # the page budget, refit only that block and its shared boundary. Both
    # owners still receive identical knots and the same pick ordinals.
    cost = defaultdict(int)
    for i, part in result.items():
        cost[owner[i]] += len(part) - 1
    crowded = set()
    for block, count in cost.items():
        old = sum(len(row[2]) // 9 - 1 for row in surface.repairs.get(block, []) if row[2])
        if count + old > surface.frames[block][5] * 8 + 128:
            crowded.add(block)
    if crowded - dense:
        if len(dense) > 64:
            raise ValueError("too many dense planting fragments")
        return fit(surface, slots, focus, points, ground, dense | crowded)
    return result, {
        "faces": len(result),
        "profiles": (len(cuts)-joins) // 2,
        "terminals":joins,
        "compact": len(dense),
        "added": sum(len(q) - 1 for q in result.values()),
    }
