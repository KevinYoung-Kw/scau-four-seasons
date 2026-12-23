# SPDX-License-Identifier: GPL-3.0-only
"""Version-checked, local read of the deployed collision and route snapshot."""

from pathlib import Path
import numpy as np
import shapely as sh

from survey import ROOT, read, sha


class Snapshot:
    def __init__(self, root):
        self.root = Path(root)
        self.file = self.root / "surface.dat"
        self.doc = d = read(self.root / "snapshot.json")
        if (
            d["schema"] != 1
            or d["atlas"] != sha(ROOT / "engine/content/campus/atlas.json")
            or d["archive"] != sha(self.file)
            or d["step"] != 2
            or d["tile"] != 32
        ):
            raise ValueError("snapshot is stale, corrupt or incompatible")
        self.by_key = {}
        off = 0
        for row in d["items"]:
            size = row["bytes"]
            if row["at"] != off or not (0 <= size <= 2**30) or row["id"] in self.by_key:
                raise ValueError("invalid field")
            self.by_key[row["id"]] = row
            off += size
        if off != self.file.stat().st_size:
            raise ValueError("invalid field lengths")
        self.raw = np.memmap(self.file, "u1", mode="r")
        self.shape = d["rows"], d["cols"]
        self.a = d["x"]
        self.b = d["z"]
        self.step = d["step"]
        self.grid = self.field("grid", "<i2").reshape(self.shape)
        self.wet = self.unpack("wet", self.shape)
        self.holes = self.unpack("holes", (d["rows"] - 1, d["cols"] - 1))
        self.grade = self.field("grade").reshape(-1, 4)
        self.trees = self.field("trees").reshape(-1, 6)

    def unpack(self, key, shape):
        return np.unpackbits(self.field(key, "u1"), bitorder="little", count=int(np.prod(shape))).reshape(
            shape
        )

    def field(self, key, fmt="<f4"):
        r = self.by_key[key]
        return np.frombuffer(self.raw, dtype=fmt, count=r["bytes"] // np.dtype(fmt).itemsize, offset=r["at"])

    def pages(self):
        for key, r in self.by_key.items():
            if r["format"] == "tri" and r["bytes"]:
                yield key, self.field(key).reshape(-1, 3, 3)

    def ways(self):
        return [
            (r[0], r[1], float(r[2]), r[3], sh.LineString([(x, -z) for x, z in r[4]]))
            for r in self.doc["profiles"]
        ]

    def extra(self, x0, y0, shape, step):
        """Keep a separate mask for installed supports, local grade edits,
        holes and wet cells. Bounds are snapped outwards to terrain vertices.
        """
        if self.step != step:
            raise ValueError("unexpected source step")
        out = np.zeros((shape[0] + 1, shape[1] + 1), np.int32)

        def add(x0s, z0s, x1s, z1s):
            def rect(s0, s1, origin, limit):
                return (
                    np.clip(np.floor((s0 - origin) / step - 0.0001).astype(int), 0, limit),
                    np.clip(np.ceil((s1 - origin) / step + 0.0001).astype(int) + 1, 0, limit),
                )

            r, b = rect(z0s, z1s, -y0, shape[0])
            c, d = rect(x0s, x1s, x0, shape[1])
            for i, j, v in [(r, c, 1), (b, c, -1), (b, d, 1), (r, d, -1)]:
                np.add.at(out, (i, j), v)

        count = pages = 0
        for key, p in self.pages():
            a = np.min(p, axis=1)
            b = np.max(p, axis=1)
            add(a[:, 0], a[:, 2], b[:, 0], b[:, 2])
            count += len(p)
            pages += 1
        sub = np.unique(self.grade[:, 0]).astype(int)
        for i, j in [np.nonzero(self.holes), divmod(sub, self.shape[1])]:
            x = self.a + j * step
            z = self.b + i * step
            add(x, z, x + step, z + step)
        i, j = np.nonzero(self.wet)
        x = self.a + j * step
        z = self.b + i * step
        add(x - step, z - step, x + step, z + step)
        return out.cumsum(axis=0).cumsum(axis=1)[:-1, :-1] > 0, dict(
            pages=pages,
            faces=count,
            hiResCells=len(sub),
            omittedCells=int(self.holes.sum()),
            wetNodes=int(self.wet.sum()),
            trees=len(self.trees),
        )

    def detail(self, key):
        return next(row for row in self.doc["profiles"] if row[0] == key)[-1]

    def source(self):
        return dict(
            world=self.doc["world"],
            atlas=self.doc["atlas"],
            contacts=self.doc["archive"],
            snapshot=sha(self.root / "snapshot.json"),
        )
