# SPDX-License-Identifier: GPL-3.0-only
"""Query a standalone packet, including old, rendered and contact surfaces.
No raster indexing by assumed origin and no automatic snap to the topmost face.
This module requires NumPy only. It can be used outside the source repository.
"""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np

SUPPORT = {"active", "garage", "step", "deck", "supports", "entity", "hump"}


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def sha(path):
    with Path(path).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def hit(points, x, y):
    points = np.asarray(points, dtype=float)
    a = points[:, 0]
    u, v = points[:, 1] - a, points[:, 2] - a
    det = u[:, 0] * v[:, 1] - v[:, 0] * u[:, 1]
    det[abs(det) < 1.0e-10] = np.nan
    dx, dy = x - a[:, 0], y - a[:, 1]
    p = (dx * v[:, 1] - dy * v[:, 0]) / det
    q = (dy * u[:, 0] - dx * u[:, 1]) / det
    ok = (p >= -1e-6) & (q >= -1e-6) & (p + q <= 1.000001)
    z = a[:, 2] + u[:, 2] * p + v[:, 2] * q
    return np.flatnonzero(ok), z[ok]


class Packet:
    def __init__(self, src):
        self.root = src = Path(src)
        self.data = d = read(src / "site.json")
        if d["schema"] != 1 or sha(src / "geometry.npz") != d["sha256"]:
            raise ValueError("packet changed")
        self.parts = []
        with np.load(src / "geometry.npz") as f:
            for m in d["pieces"]:
                k = m["key"]
                p, t = f[k + "v"], f[k + "f"]
                self.parts.append(
                    (
                        m,
                        p[:, :2].min(0),
                        p[:, :2].max(0),
                        p[t].astype(float),
                        f[k + "s"] if k + "s" in f else None,
                    )
                )

    def column(self, x, y):
        w, s, e, n = self.data["bounds"]
        if not w <= x <= e or not s <= y <= n:
            raise ValueError("outside reference window")
        rows = []
        for m, lo, hi, p, source in self.parts:
            if not lo[0] <= x <= hi[0] or not lo[1] <= y <= hi[1]:
                continue
            indices, z = hit(p, x, y)
            seen = set()
            for i, h in zip(indices, z):
                uid = m["id"]
                if round(h, 5) in seen:
                    continue
                seen.add(round(h, 5))
                record = dict(id=uid, layer=m["layer"], z=round(float(h), 5), localFace=int(i))
                if source is not None:
                    record.update(
                        page=m["page"], chunk=m["chunk"], fragment=m["first"], sourceFace=int(source[i])
                    )
                rows.append(record)
        return sorted(rows, key=lambda h: (-h["z"], h["layer"], h["id"]))

    def check(self, point):
        xyz = point["xyz"]
        if len(xyz) not in (2, 3) or not np.isfinite(xyz).all():
            raise ValueError("Blender XYZ metres required")
        x, y = map(float, xyz[:2])
        rows = self.column(x, y)
        owner = point.get("host")
        report = dict(name=point.get("name"), role=point.get("role"), xyz=xyz, host=owner, levels=rows)
        if len(xyz) == 2:
            report["result"] = "column"
            return report
        z = float(xyz[2])
        if owner:
            possible = [r for r in rows if r["id"] == owner and r["layer"] in SUPPORT | {"roof"}]
        else:
            possible = [r for r in rows if r["layer"] in SUPPORT]
        if not possible:
            report["result"] = "no-host" if owner else "no-support"
            return report
        possible.sort(key=lambda h: abs(h["z"] - z))
        if (
            not owner
            and len(possible) > 1
            and any(abs(r["z"] - possible[0]["z"]) > 0.003 for r in possible[1:])
        ):
            report["result"] = "select-host"
            return report
        if any(
            abs(r["z"] - possible[0]["z"]) > 0.003
            and abs(abs(r["z"] - z) - abs(possible[0]["z"] - z)) < 0.003
            for r in possible[1:]
        ):
            report["result"] = "select-level"
            return report
        chosen = possible[0]
        report.update(result="measured", match=chosen, dzM=round(z - chosen["z"], 6))
        return report

    def pair(self, other, key, peer):
        if any(self.data[k] != other.data[k] for k in ("lattice", "world")):
            raise ValueError("changed survey or game version")
        checks = []
        # The comparison uses the actual packet buffers, including the custom
        # normals, not just hashes inherited from the parent index.
        for label in ["r74", "study"]:

            def geometry(which, name):
                d = which.data
                (k,) = [row["key"] for row in d["pieces"] if row["layer"] == label and row["id"] == name]
                with np.load(which.root / "geometry.npz") as f:
                    return f[k + "v"], f[k + "n"]

            a, na = geometry(self, key)
            b, nb = geometry(other, peer)

            def tile_coords(k):
                i, j = k.removeprefix("X").split("Y")
                return np.asarray([int(i), int(j)])

            i, j = tile_coords(key), tile_coords(peer)
            diff = j - i
            if abs(diff).sum() != 1:
                raise ValueError("choose two face-adjacent parcels")
            axis = int(diff[0] == 0)
            boundary = max(i[axis], j[axis]) * 128
            stations = i[1 - axis] * 128 + np.arange(129)

            def take(p, n):
                ids = np.flatnonzero(p[:, axis] == boundary)
                ids = ids[np.argsort(p[ids, 1 - axis])]
                if not np.array_equal(p[ids, 1 - axis], stations):
                    raise ValueError("packet does not cover the complete border")
                return p[ids], n[ids]

            a, na = take(a, na)
            b, nb = take(b, nb)
            checks.append(
                dict(
                    layer=label,
                    stations=len(a),
                    maxErrorM=float(abs(a - b).max()),
                    maxNormalError=float(abs(na - nb).max()),
                    elevationsM=a[:, 2].round(5).astype(float).round(5).tolist(),
                )
            )
        return dict(
            a=key,
            b=peer,
            checks=checks,
            ok=all(q["maxErrorM"] == 0 and q["maxNormalError"] == 0 for q in checks),
        )


def main(a):
    packet = Packet(a.site)
    report = {k: packet.data[k] for k in ("world", "lattice", "bounds", "frame")}
    if a.compare:
        folder, key, peer = a.compare
        report["edge"] = packet.pair(Packet(folder), key, peer)
    else:
        if a.file:
            claims = read(a.file)
            if claims["world"] != packet.data["world"] or claims["lattice"] != packet.data["lattice"]:
                raise ValueError("stale anchor file")
            points = claims["anchors"]
        else:
            points = [dict(name=a.name, xyz=a.at, host=a.host)]
        report["anchors"] = [packet.check(q) for q in points]
    text = json.dumps(report, indent=1, ensure_ascii=False, allow_nan=False)
    if a.out:
        with a.out.open("x", encoding="utf8") as f:
            f.write(text + "\n")
    else:
        print(text)
    if a.compare and not report["edge"]["ok"]:
        raise SystemExit(1)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("site", type=Path)
    g = p.add_mutually_exclusive_group(required=True)
    g.add_argument("--at", type=float, nargs="+")
    g.add_argument("--file", type=Path)
    g.add_argument("--compare", nargs=3, metavar=("OTHER", "TILE", "NEIGHBOUR"))
    p.add_argument("--name")
    p.add_argument("--host")
    p.add_argument("--out", type=Path)
    main(p.parse_args())
