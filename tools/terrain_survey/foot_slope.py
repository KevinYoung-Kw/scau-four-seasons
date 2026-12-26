# SPDX-License-Identifier: GPL-3.0-only
"""Refit the walkable verge above Huashan Road, keeping the adjoining
paving, the original slope perimeter and every source face address.
"""
from collections import defaultdict
from hashlib import sha256

import numpy as np
from planting_fit import inside, profile
from scipy.optimize import linprog
from scipy.sparse import csr_matrix
from street_clearance import constraints, decks


def perimeter(triangles):
    edges = set()
    for tri in np.rint(triangles * 1000).astype(int):
        for a, b in zip(tri, np.roll(tri, -1, axis=0), strict=True):
            edge = tuple(a), tuple(b)
            if edge in edges:
                raise ValueError("duplicate west verge edge")
            edges.add(edge)
    return {e for e in edges if e[::-1] not in edges}


def shoulder(tri, ground):
    # Two long edges adjoin the original stone steps. Leave those endpoints
    # and their slope untouched, adding a parallel line of controls 10 cm
    # inside the turf so the transition does not span the full triangle.
    side = abs(tri[:, 0] + 1088.6) < .001
    if side.sum() != 2:
        return None
    a, b = tri[side]
    (tip,) = tri[~side]
    f = .10 / abs(tip[0] + 1088.6)
    u, v = (1 - f) * a + f * tip, (1 - f) * b + f * tip
    points = np.linspace(u + .07 * (v - u), u + .93 * (v - u), 3)
    points[:, 1] = ground(points)
    return points


def split(source, ground):
    """Only cut internal edges. The owner on the other side receives
    the very same knots, in reverse order, before mm quantisation."""
    edges = defaultdict(list)
    for i, tri in enumerate(source):
        for j, (a, b) in enumerate(zip(tri, np.roll(tri, -1, axis=0), strict=True)):
            edges[tuple(sorted((tuple(a), tuple(b))))].append((i, j))
    cuts = {}
    for pair in edges.values():
        if len(pair) == 1:
            continue
        (i, j), (u, v) = pair
        a, b = source[i, j], source[i, (j + 1) % 3]
        if not (np.array_equal(a, source[u, (v + 1) % 3]) and np.array_equal(b, source[u, v])):
            raise ValueError("ambiguous west verge edge")
        samples = profile(a, b, ground, .007)
        cuts[i, j] = samples
        cuts[u, v] = samples[::-1]
    if len(cuts) != 28:
        raise ValueError("changed west verge adjacency")
    for i, tri in enumerate(source):
        rim = []
        for j in range(3):
            rim.append(tri[j])
            rim.extend(cuts.get((i, j), []))
        yield inside(tri, rim, ground, .012, metric=True, seeds=shoulder(tri, ground))


def settle(source, mesh, pavement, ground):
    """Minimise total vertical error to the measured surface. A direct
    snap can create a nearly vertical triangle against a locked kerb.
    Bound the directional derivative of every triangle and test every
    vertex of every overlap polygon against the visible road surface."""
    points, keys = np.unique(mesh.reshape((-1, 3)), axis=0, return_inverse=True)
    ids = keys.reshape(-1, 3)
    if len(np.unique(points[:, ::2], axis=0)) != len(points):
        raise ValueError("non-unique verge height")
    n = len(points)
    target = ground(points)
    matrix, rhs = [], []
    for sign in (1, -1):
        matrix.append(np.c_[sign * np.eye(n), -np.eye(n)])
        rhs.append(sign * target)
    gradient = np.linalg.inv(mesh[:, 1:, ::2] - mesh[:, :1, ::2]) @ np.array([[-1, 1, 0], [-1, 0, 1]])
    for angle in np.arange(8) * np.pi * .25:
        rows = np.zeros((len(ids), 2 * n))
        rows[np.arange(len(ids))[:, None], ids] = np.array([np.cos(angle), np.sin(angle)]) @ gradient
        matrix.append(rows)
        rhs.append(np.full(len(ids), 1.05))
    xz, dy, parent = constraints(pavement, mesh)
    if not len(parent) or not np.isfinite(dy).all():
        raise ValueError("missing road clearance constraints")
    t = mesh[parent][:, :, ::2]
    uv = np.einsum("nk,nkj->nj", xz - t[:, 0], np.linalg.inv(t[:, 1:] - t[:, :1]))
    weights = np.c_[1 - uv.sum(1), uv]
    rows = np.zeros((len(parent), 2 * n))
    rows[np.arange(len(parent))[:, None], ids[parent]] = weights
    matrix.append(rows)
    rhs.append(np.sum(weights * mesh[parent, :, 1], axis=1) - dy - .011)
    boundary = perimeter(source)
    locked = {a for a, _ in boundary}
    bounds = [(p[1], p[1]) if tuple(np.rint(p * 1000).astype(int)) in locked else (None, None) for p in points]
    result = linprog(
        np.r_[np.zeros(n), np.ones(n)], A_ub=csr_matrix(np.vstack(matrix)), b_ub=np.concatenate(rhs),
        bounds=bounds + [(0, None)] * n, method="highs",
    )
    if not result.success or not np.isfinite(result.x).all():
        raise ValueError("no continuous fit at the street verge")
    final = mesh.copy()
    final[:, :, 1] = np.round(result.x[:n][ids], 3)
    normal = np.cross(final[:, 1] - final[:, 0], final[:, 2] - final[:, 0])
    if np.any(normal[:, 1] <= .00001) or perimeter(final) != boundary:
        raise ValueError("invalid west verge face or boundary")
    slope = np.linalg.norm(normal[:, ::2], axis=1) / normal[:, 1]
    clearance = -constraints(pavement, final)[1].max()
    if not np.isfinite(clearance) or slope.max() > 1.15 or clearance < .010:
        raise ValueError("invalid grade or overlap at street verge")
    return final, {"triangles": len(final), "maxSlope": round(float(slope.max()), 5),
                   "clearanceM": round(float(clearance), 5)}


def shore_verge(course, parts, grade, surface, blocks, flags, protected):
    # Four walkable faces and their adjoining triangles. Cut every interior
    # edge as a pair, never the outer join at the stone apron or buildings.
    key = ["7997b193e9d3e16b", 5, 0, 4717, 317]
    (owner,) = [i for i, r in enumerate(blocks) if r[:5] == key]
    edits = surface.repairs[owner]
    desired = [0, 1, 2, 4, 6, 7, 8, 9, 47, 60, 61, 64, 65]
    if key[0] in protected or surface.frames[owner][4] != .001 or {r[0] for r in edits} & set(desired):
        raise ValueError("unavailable street verge")
    table = {surface.ordinal[i]: int(i) for i in np.flatnonzero(surface.chunks == owner)}
    rows = [table[k] for k in desired]
    vertices = surface.v[rows]
    mm = np.rint(vertices["p"].astype(float) * 1000).astype("<i4")
    signature = sha256(mm.tobytes() + vertices["ink"].tobytes()).hexdigest()
    if flags & set(rows) or signature != "ea03b396576d8942a817d3e8291172e8d5e5f694da60260148da8d885ff1ea66":
        raise ValueError("changed street verge")
    source = mm * .001

    def ground(points):
        return grade(points) - .004

    pieces = list(split(source, ground))
    pavement = np.concatenate(decks(course, parts))
    amended, report = settle(source, np.concatenate(pieces), pavement, ground)
    start = 0
    for face, row, tri, piece in zip(desired, rows, source, pieces, strict=True):
        end = start + len(piece)
        old = surface.local(row, tri)
        patch = surface.local(row, amended[start:end])
        if not len(patch) % 2 or len(patch) > 127:
            raise ValueError("street verge exceeds its source face budget")
        edits.append([face, old.ravel().tolist(), patch.ravel().tolist()])
        start = end
    return report
