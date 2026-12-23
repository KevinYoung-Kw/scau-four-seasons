# SPDX-License-Identifier: GPL-3.0-only
"""Exact crops of a half-step shifted, 2 m triangulation into 128 m parcels.
No remeshing or resampling in the interior. Boundary cuts are every metre.
All computations are in the common (east, north) frame, not a tile-local datum.
"""

from functools import lru_cache
import hashlib

import numpy as np

EDGE = 128
SIDES = "NSEW"
OPPOSITE = dict(N="S", S="N", E="W", W="E")
STEPS = dict(N=(0, 1), S=(0, -1), E=(1, 0), W=(-1, 0))


def name(tx, ty):
    return f"X{tx:+03d}Y{ty:+03d}"


@lru_cache(maxsize=1)
def topology():
    # A..B increasing col. C..D next row, decreasing northing.
    coords = [0, *range(1, EDGE, 2), EDGE]
    vertices = {}
    triangles = []

    def index(a, b):
        return vertices.setdefault((a, b), len(vertices))

    for y, t in zip(coords, coords[1:]):
        for x, s in zip(coords, coords[1:]):
            a, b, c, d = index(x, y), index(s, y), index(x, t), index(s, t)
            if x == 0 and t - y == 2:
                m = index(x, y + 1)
                tris = [(a, m, b), (m, c, b), (b, c, d)]
            elif s == EDGE and t - y == 2:
                m = index(s, y + 1)
                tris = [(a, c, b), (b, c, m), (m, c, d)]
            elif y == 0 and s - x == 2:
                m = index(x + 1, y)
                tris = [(a, c, m), (m, c, b), (b, c, d)]
            elif t == EDGE and s - x == 2:
                m = index(x + 1, t)
                tris = [(a, c, b), (b, c, m), (b, m, d)]
            else:
                tris = [(a, c, b), (b, c, d)]
            triangles.extend(tris)
    p = np.asarray(list(vertices), np.int32)
    t = np.asarray(triangles, np.int32)
    edges = {
        k: np.asarray([vertices[pair] for pair in pts], np.int32)
        for k, pts in {
            "N": [(i, 0) for i in range(EDGE + 1)],
            "S": [(i, EDGE) for i in range(EDGE + 1)],
            "W": [(0, i) for i in range(EDGE + 1)],
            "E": [(EDGE, i) for i in range(EDGE + 1)],
        }.items()
    }
    return p, t, edges


def digest(*arrays):
    h = hashlib.sha256()
    for a in arrays:
        h.update(np.ascontiguousarray(a, dtype="<f4").tobytes())
    return h.hexdigest()


def sample(array, tx, ty, x0=-1779, y0=1269):
    # Cropping exactly half way through a triangle edge is a linear average.
    # Split normals are derived from the same six incident faces as on the
    # unsplit surface. Use the full master for the outer ring, never padding.
    p, t, edges = topology()
    x = tx * EDGE + p[:, 0]
    y = (ty + 1) * EDGE - p[:, 1]
    h, w = array.shape
    r, c = (y0 - y) // 2, (x - x0) // 2
    if r.min() < 1 or c.min() < 1 or r.max() >= h - 2 or c.max() >= w - 2:
        raise ValueError("missing 2 m normal apron")
    i, j = (y0 - y) % 2, (x - x0) % 2
    # When both coordinates are odd multiples of the half step, the
    # diagonal is (r+1,c) to (r,c+1), not the other two corners.
    r1, c1 = r + i, c
    r2, c2 = r, c + j
    z = (array[r1, c1] + array[r2, c2]) * 0.5

    def normal(r, c):
        vx = array[r, c + 1] - array[r, c - 1]
        vy = array[r - 1, c] - array[r + 1, c]
        d = array[r - 1, c + 1] - array[r + 1, c - 1]
        vec = np.column_stack((-(2 * vx + d - vy), -(2 * vy + d - vx), np.full(len(x), 12.0)))
        return vec / np.linalg.norm(vec, axis=1)[:, None]

    ns = normal(r1, c1) + normal(r2, c2)
    ns /= np.linalg.norm(ns, axis=1)[:, None]
    return np.c_[x, y, z].astype("<f4"), ns.astype("<f4")


def fingerprints(positions, normals):
    return {s: digest(positions[ii], normals[ii]) for s, ii in topology()[2].items()}
