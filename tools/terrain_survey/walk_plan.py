# SPDX-License-Identifier: GPL-3.0-only
"""Select repeatable slope and shared-boundary traversals in a full 2 m game capture.
Select by terrain geometry alone, before running the controller. No simulation input
can rewrite the result to avoid failed routes.
"""

import argparse
from pathlib import Path

import numpy as np
from ground import STEP, X0, Y0
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from survey import read, write


def plan(data, capture, stage, out):
    zones = list(read(data / "layout.json")["districts"])
    raw = np.load(data / "elevation.npz", allow_pickle=False)
    f = read(capture / "capture.json")["frame"]
    rows, cols = f["rows"], f["cols"]
    r, c = np.indices((rows, cols))
    X = f["x"] + c * 2
    Z = f["z"] + r * 2
    j = ((X - X0) / STEP).astype(int)
    i = ((Y0 + Z) / STEP).astype(int)
    grid = np.fromfile(capture / "survey.i16", "<i2").reshape(rows, cols)
    delta = np.fromfile(stage / "delta.i16", "<i2").reshape(rows, cols)
    soil = (grid + delta) * 0.01
    region = raw["zone"][i, j]
    protect = raw["protection"][i, j]
    # Eliminate only measurement strips that hit original structures, not
    # stretches where the game controller fails. Roads may be crossed.
    block = (region == 0) | ((protect & 254) != 0)
    wet = np.unpackbits(np.fromfile(capture / "water.u8", "u1"), bitorder="little", count=grid.size)
    block |= wet.reshape(grid.shape) > 0
    grad = np.hypot(*np.gradient(soil, 2))
    clearance = nd.distance_transform_edt(~block) * 2
    trees = np.fromfile(capture / "forest.f32", "<f4").reshape(-1, 6)
    stem = cKDTree(trees[:, [0, 2]])
    candidates = {}
    for dz, dx in [(0, 1), (1, 0), (1, 1), (1, -1)]:
        for width in [8, 5, 3]:
            a = np.s_[width:-width, width:-width]
            aa = (
                slice(width - dz * width, rows - width - dz * width),
                slice(width - dx * width, cols - width - dx * width),
            )
            bb = (
                slice(width + dz * width, rows - width + dz * width),
                slice(width + dx * width, cols - width + dx * width),
            )
            src = region[aa]
            dst = region[bb]
            for name, mask, weight in [
                (
                    "slope",
                    (src == dst) & (src == region[a]) & (src > 0) & ((delta[a] != 0) | (src == 3)),
                    abs(delta[a]) / 38 + abs(soil[aa] - soil[bb]),
                ),
                (
                    "join",
                    (src != dst) & (src > 0) & (dst > 0),
                    abs(delta[a]) / 20 + abs(soil[aa] - soil[bb]) * 0.25,
                ),
            ]:
                mask &= (clearance[a] >= 2) & (grad[a] <= 0.27)
                u, v = np.nonzero(mask)
                if not len(u):
                    continue
                s = np.minimum(src[u, v], dst[u, v])
                t = np.maximum(src[u, v], dst[u, v])
                base = weight[u, v] + np.minimum(8, clearance[a][u, v]) * 0.16
                u += width
                v += width
                off = np.arange(-width, width + 1)[None, :]
                rr = u[:, None] + dz * off
                cc = v[:, None] + dx * off
                keep = (clearance[rr, cc].min(1) >= 2) & (grad[rr, cc].max(1) < 0.30)
                keep &= ((region[rr, cc] == s[:, None]) | (region[rr, cc] == t[:, None])).all(1)
                if name == "join":
                    keep &= np.sum(region[rr, cc][:, 1:] != region[rr, cc][:, :-1], axis=1) == 1
                base += width * 0.45
                for tag in np.unique(s[keep] * 16 + t[keep]):
                    idx = np.flatnonzero(keep & (s * 16 + t == tag))
                    key = (
                        name
                        + "-"
                        + zones[tag // 16 - 1]
                        + ("" if name == "slope" else "-" + zones[tag % 16 - 1])
                    )
                    best = idx[np.argsort(-base[idx])[:180]]
                    start = np.stack((X[rr[best, 0], cc[best, 0]], Z[rr[best, 0], cc[best, 0]]), axis=1)
                    end = np.stack((X[rr[best, -1], cc[best, -1]], Z[rr[best, -1], cc[best, -1]]), axis=1)
                    pts = (
                        start[:, None, :]
                        + np.linspace(0, 1, 4 * width + 1)[None, :, None] * (end - start)[:, None, :]
                    )
                    dist = stem.query(pts)[0].min(1)
                    good = np.where(dist > 1.35, base[best] + np.minimum(3, dist) * 0.3, -1)
                    k = good.argmax()
                    if good[k] > candidates.get(key, (-1,))[0]:
                        ix = best[k]
                        candidates[key] = (
                            good[k],
                            {
                                "name": key,
                                "points": [start[k].tolist(), end[k].tolist()],
                                "clearance": round(float(dist[k]), 2),
                                "maxCm": int(abs(delta[rr[ix], cc[ix]]).max()),
                            },
                        )
    result = [v[1] for k, v in sorted(candidates.items())]
    write(out, result)
    print(len(result), "routes", [(q["name"], q["maxCm"]) for q in result])


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for key in ("data", "capture", "stage", "out"):
        p.add_argument(key, type=Path)
    plan(**vars(p.parse_args()))
