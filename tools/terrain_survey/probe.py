# SPDX-License-Identifier: GPL-3.0-only
"""Local survey query for artists and agents. NumPy only. No writes or network."""

import argparse
from pathlib import Path
import json
import math

import numpy as np

from lattice import EDGE, name
from section import read, sha

FLAGS = {
    1: "road-or-span",
    2: "foundation",
    4: "water",
    8: "sports-or-plaza",
    16: "fixed-interface",
    32: "outside",
    64: "installed-support-or-hole",
}


def cell(x, y):
    col = (1779.0 + x) * 0.5
    row = (1269.0 - y) * 0.5
    if not (0 <= col < 1779 and 0 <= row < 1139):
        raise ValueError("outside the 2 m reference")
    r, c = math.floor(row), math.floor(col)
    u, v = col - c, row - r
    if u + v <= 1:
        yield r, c, 1 - u - v
        yield r, c + 1, u
        yield r + 1, c, v
    else:
        yield r + 1, c + 1, u + v - 1
        yield r, c + 1, 1 - v
        yield r + 1, c, 1 - u


class Master:
    def __init__(self, base):
        base = Path(base)
        self.report = read(base / "report.json")
        self.layout = read(base / "layout.json")
        grid = base / "elevation.npz"
        if not (
            self.report["schema"] == self.layout["schema"] == 1
            and sha(grid) == self.report["stored"] == self.layout["lattice"]
            and self.layout["runtime"] == self.report["live"]
            and self.layout["edge"] == EDGE
            and self.report["shape"] == [1140, 1780]
        ):
            raise ValueError("different ground, grid or assembly")
        with np.load(grid) as f:
            self.data = {key: f[key] for key in f.files}
        self.zones = self.report["zoneOrder"]

    def at(self, x, y):
        tile = name(math.floor(x / EDGE), math.floor(y / EDGE))
        if tile not in self.layout["tiles"]:
            raise ValueError("outside working tiles")
        t = self.layout["tiles"][tile]
        rows = [a for a in cell(x, y) if a[2] > 1e-12]
        a = self.data

        def z(k):
            value = sum(float(a[k][r, c]) * w for r, c, w in rows)
            return round(value, 5) if math.isfinite(value) else None

        flags = 0
        zones = set()
        for r, c, _ in rows:
            flags |= int(a["protection"][r, c])
            zones.add(int(a["zone"][r, c]))
        near = np.linalg.norm(a["xyz"][:, :2] - [x, y], axis=1)
        i = int(near.argmin())
        obs = dict(source=str(a["ids"][i]), kind=str(a["kind"][i]), distanceM=round(float(near[i]), 3))
        old = z("history")
        delta = z("delta")
        trial = round(sum(float(a["bed"][r, c] + a["delta"][r, c] * 0.001) * w for r, c, w in rows), 5)
        return dict(
            xy=[x, y],
            tile=tile,
            owners=t["owners"],
            adjacent=t["adjacent"],
            sampleZones=[self.zones[k - 1] for k in sorted(zones - {0})],
            border=0 in zones or len(zones) > 1,
            locks=[label for bit, label in FLAGS.items() if flags & bit],
            priorBedZ=z("bed"),
            priorDesignZ=z("prior"),
            trialBedZ=trial,
            changeMm=delta,
            historicGridH=old,
            nearestHistoricSample=obs,
            history="local-interpolation" if old is not None else "no-contiguous-support",
        )


def query(master, coords, game=False, spacing=2.0):
    """Include both ends. A profile samples the soil only, never infers a route."""
    v = np.asarray(coords, float).reshape(-1, 2)
    if not np.isfinite(v).all() or not 0 < spacing or len(v) not in [1, 2]:
        raise ValueError("select a point or two ends")
    if game:
        v[:, 1] *= -1
    dist = math.dist(*v) if len(v) == 2 else 0.0
    if not math.isfinite(dist) or not math.isfinite(spacing) or dist > 10000 * spacing:
        raise ValueError("sample at most 10001 positions per line")
    intervals = math.ceil(dist / spacing)
    pts = np.linspace(v[0], v[-1], intervals + 1)
    return dict(
        schema=1,
        lattice=master.layout["lattice"],
        xy="east north m",
        z="Blender up m",
        note="仅查询源土层。旧图 H 按有效格点插值，缺测为 null。桥面、台阶、地库和可走支撑另查单点工作包。",
        samples=[dict(distanceM=round(float(np.linalg.norm(p - v[0])), 4), **master.at(*p)) for p in pts],
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("base", type=Path)
    g = parser.add_mutually_exclusive_group(required=True)
    g.add_argument("--at", nargs=2, type=float)
    g.add_argument("--line", nargs=4, type=float)
    parser.add_argument("--game", action="store_true", help="input X and south-positive Z")
    parser.add_argument("--spacing", type=float, default=2.0)
    a = parser.parse_args()
    print(
        json.dumps(
            query(Master(a.base), a.line or a.at, a.game, a.spacing),
            ensure_ascii=False,
            allow_nan=False,
            indent=2,
        )
    )
