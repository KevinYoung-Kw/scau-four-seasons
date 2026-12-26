# SPDX-License-Identifier: GPL-3.0-only
"""Sample the same two triangles and road subdivisions as SurfaceData.height."""

import numpy as np
from game_relief import field
from survey import read


class Grade:
    def __init__(self, folder, frame, grid, patches=None):
        self.frame = frame
        self.grid = grid
        data = read(folder / "road-grade.json")
        self.n = n = data["divisions"]
        width = n + 1
        if n != 4 or (data["rows"], data["cols"]) != grid.shape or grid.shape != (frame["rows"], frame["cols"]):
            raise ValueError("stale road refinement")
        rows = data["patches"] if patches is None else patches
        if (
            not isinstance(rows, list)
            or len(rows) > 100000
            or any(
                not isinstance(row, list)
                or len(row) != width * width + 1
                or any(type(v) is not int for v in row)
                for row in rows
            )
        ):
            raise ValueError("invalid road patch")
        points = np.asarray(rows, dtype=np.int64).reshape(-1, width * width + 1)
        keys = points[:, 0]
        if (
            np.any(np.diff(keys) <= 0)
            or np.any(keys < 0)
            or np.any(keys >= grid.size - frame["cols"])
            or np.any(keys % frame["cols"] == frame["cols"] - 1)
            or np.any(points[:, 1:] < -250)
            or np.any(points[:, 1:] > 250)
            or np.any(points[:, [1, 5, 21, 25]])
        ):
            raise ValueError("invalid road patch")
        self.index = np.zeros(grid.size, dtype=np.int32)
        self.index[keys] = np.arange(len(points)) + 1
        self.samples = np.zeros((len(keys) + 1, width * width), dtype=np.int16)
        self.samples[1:] = points[:, 1:]

    def offset(self, x, z):
        f, n = self.frame, self.n
        east = (np.asarray(x, dtype=float) - f["x"]) / f["cell"]
        south = (np.asarray(z, dtype=float) - f["z"]) / f["cell"]
        i = east.astype(int).clip(0, f["cols"] - 2)
        j = south.astype(int).clip(0, f["rows"] - 2)
        k = self.index[j * f["cols"] + i]
        valid = k != 0
        if not np.any(valid):
            return np.zeros_like(east)
        dx = (east - i)[valid] * n
        dz = (south - j)[valid] * n
        a = dx.astype(int).clip(0, n - 1)
        b = dz.astype(int).clip(0, n - 1)
        at = a + (n + 1) * b
        u, v = dx - a, dz - b
        p = self.samples
        row = k[valid]
        h = p[row, at]
        right = p[row, at + 1]
        bottom = p[row, at + n + 1]
        corner = p[row, at + n + 2]
        result = np.zeros_like(east)
        result[valid] = (
            h + (right - h) * u + (bottom - h) * v + np.maximum(0, u + v - 1) * (h - right - bottom + corner)
        )
        return result

    def __call__(self, points):
        x, z = points[..., 0], points[..., 2]
        return (field(self.grid, x, z, self.frame) + self.offset(x, z)) * 0.01
