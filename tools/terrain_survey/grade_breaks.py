# SPDX-License-Identifier: GPL-3.0-only
"""Measure the largest vertical gap between a soil triangle and the 2 m bed.

On a clipped pair of triangles the height difference is affine. Its extrema
are at the original vertices, crossings with the lattice or lattice vertices
inside the triangle. The contact grid is aligned to multiples of two metres.
The finer kerb profile is still probed separately in refine_soil.
"""

import numpy as np


def crossing_errors(triangles, expected):
    """Include the fixed NE/SW diagonal as well as the grid axes."""
    peak = np.zeros(len(triangles))
    for side in range(3):
        a, b = triangles[:, side], triangles[:, (side + 1) % 3]
        for axis in (0, 2, None):
            if axis is None:
                p, q = a[:, 0] + a[:, 2], b[:, 0] + b[:, 2]
            else:
                p, q = a[:, axis], b[:, axis]
            high = np.maximum(p, q)
            line = (np.floor(np.minimum(p, q) * 0.5) + 1) * 2
            while (ids := np.flatnonzero(line < high - 0.0001)).size:
                t = (line[ids] - p[ids]) / (q[ids] - p[ids])
                points = a[ids] + t[:, None] * (b[ids] - a[ids])
                peak[ids] = np.maximum(peak[ids], abs(points[:, 1] - expected(points)))
                line[ids] += 2
    return peak


def internal_errors(triangles, expected):
    """Test lattice vertices in bounded strips. Skip collapsed faces."""
    a = triangles[:, 0]
    u, v = triangles[:, 1] - a, triangles[:, 2] - a
    det = u[:, 0] * v[:, 2] - u[:, 2] * v[:, 0]
    peak = np.zeros(len(a))
    box = triangles[:, :, ::2]
    lo, hi = np.ceil(box.min(1) * 0.5) * 2, box.max(1)
    dx = 0
    while (rows := np.flatnonzero((lo[:, 0] + dx <= hi[:, 0]) & (abs(det) > 1e-7))).size:
        dz = 0
        while (r := rows[lo[rows, 1] + dz <= hi[rows, 1]]).size:
            x, z = lo[r, 0] + dx - a[r, 0], lo[r, 1] + dz - a[r, 2]
            i = (x * v[r, 2] - z * v[r, 0]) / det[r]
            j = (z * u[r, 0] - x * u[r, 2]) / det[r]
            inside = (i >= 0) & (j >= 0) & (i + j <= 1)
            ids = r[inside]
            points = a[ids] + i[inside, None] * u[ids] + j[inside, None] * v[ids]
            peak[ids] = np.maximum(peak[ids], abs(points[:, 1] - expected(points)))
            dz += 2
        dx += 2
    return peak


def include_breaks(peak, triangles_mm, parents, expected):
    """The caller already verified original vertices and source ownership."""
    triangles = triangles_mm * 0.001
    np.maximum.at(peak, parents, crossing_errors(triangles, expected))
    np.maximum.at(peak, parents, internal_errors(triangles, expected))
