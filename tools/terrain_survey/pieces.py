# SPDX-License-Identifier: GPL-3.0-only
"""Build temporary mesh buffers for Blender. A triangle belongs to one bucket.
No thinning, nearest-neighbour height painting, or duplicate bordering roads.
"""

import argparse
from collections import defaultdict
from pathlib import Path

import numpy as np

from ground import DATUM, SURFACES, read, write, mesh, sha
from lattice import EDGE, name
from snapshot import Snapshot


def roadbed(src, bounds=None):
    """Replicate stream.ts land triangles and its shared 4x4 grade subdivision.
    This is a separate reference, never merged with the old mesh.
    """
    h, w = src.shape
    j0 = i0 = 0
    j1, i1 = h, w
    if bounds:
        x, y, e, n = bounds
        i0 = max(0, int((x - src.a) // src.step))
        i1 = min(w, int(np.ceil((e - src.a) / src.step)) + 1)
        j0 = max(0, int((-n - src.b) // src.step))
        j1 = min(h, int(np.ceil((-y - src.b) / src.step)) + 1)
        if i0 >= i1 - 1 or j0 >= j1 - 1:
            raise ValueError("empty grade area")
    dy, dx = np.indices((j1 - j0, i1 - i0))
    dy += j0
    dx += i0
    p = np.c_[
        src.a + dx.ravel() * src.step,
        -src.b - dy.ravel() * src.step,
        src.grid[j0:j1, i0:i1].ravel() * 0.01 + DATUM,
    ]
    offsets = defaultdict(dict)
    local_w = i1 - i0
    for k, i, j, value in src.grade:
        row, col = divmod(int(k), w)
        if j0 <= row < j1 - 1 and i0 <= col < i1 - 1:
            offsets[(row - j0) * local_w + col - i0][int(j), int(i)] = int(value)
    w = local_w
    keys = np.array(list(offsets), dtype=int)
    skip = src.holes[j0 : j1 - 1, i0 : i1 - 1]
    r, c = np.indices(skip.shape)
    holes = skip.astype(bool)
    holes[keys // w, keys % w] = True
    ix = (r * w + c)[~holes]
    t = np.vstack([np.stack([ix, ix + w, ix + 1], 1), np.stack([ix + 1, ix + w, ix + w + 1], 1)])
    if not len(keys):
        return p, t
    keys = keys[~skip[keys // w, keys % w].astype(bool)]
    if not len(keys):
        return p, t
    l, m = np.indices((5, 5))
    d = np.array([[[offsets[k].get((i, j), 0) for j in range(5)] for i in range(5)] for k in keys]) * 0.01
    u, v = m * 0.25, l * 0.25
    beta = np.maximum(0, u + v - 1)
    a, b, c, e = (p[keys + k, 2, None, None] for k in [0, 1, w, w + 1])
    z = a + (b - a) * u + (c - a) * v + (e - b - c + a) * beta + d
    extra = np.stack(
        [p[keys, 0, None, None] + src.step * u, p[keys, 1, None, None] - src.step * v, z], axis=3
    )
    base = np.arange(len(keys)) * 25 + len(p)
    k = (base[:, None, None] + m[:4, :4] + l[:4, :4] * 5).ravel()
    faces = np.vstack([np.stack([k, k + 5, k + 1], 1), np.stack([k + 1, k + 5, k + 6], 1)])
    return np.vstack([p, extra.reshape(-1, 3)]), np.vstack([t, faces])


def pack(layout, root, live, out, review=None):
    spec = read(layout)
    if spec["runtime"] != live.source():
        c = read(review)["compatibility"] if review else {}
        if not c.get("reusable") or c["previous"] != spec["runtime"] or c["current"] != live.source():
            raise ValueError("snapshot mismatch")
    out.mkdir(parents=True, exist_ok=False)
    cells = {(q["tx"], q["ty"]) for q in spec["tiles"].values()}
    halo = {k: set() for k in cells}
    for a, b in cells:
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                halo.setdefault((a + dx, b + dy), set())
    model = root / "model"
    buckets = defaultdict(dict)
    ranges = defaultdict(list)
    totals = {}

    def add(kind, source, p, t):
        if not len(t):
            return
        p = np.asarray(p, dtype="<f4")
        t = np.asarray(t, dtype="<i4")
        if not np.isfinite(p).all() or t.min() < 0 or t.max() >= len(p):
            raise ValueError("invalid mesh " + source)
        xyz = p[t, :2]
        positions = np.floor(xyz.mean(1) / EDGE).astype(int)
        labels = positions[:, 0] * 4096 + positions[:, 1]
        iv = np.argsort(labels, kind="stable")
        blocks = np.split(iv, np.flatnonzero(np.diff(labels[iv])) + 1)
        total = 0
        for group in blocks:
            tx, ty = map(int, positions[group[0]])
            if (tx, ty) not in halo:
                lo, hi = xyz[group].min((0, 1)), xyz[group].max((0, 1))
                if not any(
                    x * EDGE <= hi[0]
                    and (x + 1) * EDGE >= lo[0]
                    and y * EDGE <= hi[1]
                    and (y + 1) * EDGE >= lo[1]
                    for x, y in cells
                ):
                    continue
            token = name(tx, ty)
            dest = buckets[token]
            label = kind + "." + str(len(ranges[token]))
            indices, local = np.unique(t[group].ravel(), return_inverse=True)
            dest[label + "p"] = p[indices]
            dest[label + "t"] = local.reshape(-1, 3).astype("<i4")
            ranges[token].append(dict(source=source, kind=kind, key=label, faces=len(group)))
            total += len(group)
            lo, hi = (
                np.floor(xyz[group].min((0, 1)) / EDGE).astype(int),
                np.floor(xyz[group].max((0, 1)) / EDGE).astype(int),
            )
            for i in range(lo[0], hi[0] + 1):
                for j in range(lo[1], hi[1] + 1):
                    if (i, j) in cells:
                        halo[i, j].add(token)
        totals[source] = [len(t), total]

    for k in [
        *SURFACES,
        *sorted(set(read(model / "spans.json").values())),
        *sorted(f.stem for f in model.glob("water-*.npz")),
    ]:
        kind = "water" if k.startswith(("water", "river")) else ("span" if k.startswith("span") else k)
        add(kind, k, *mesh(model, k))
    add("current", "grid", *roadbed(live))
    chunks = defaultdict(list)
    for key, faces in live.pages():
        k = key.split(".")[1]
        tag = (
            "deck"
            if "deck" in k or k == "garden-ridge" or "roadbed-edge" in k
            else "roof"
            if "roof" in k
            else "slab"
        )
        p = np.column_stack((faces[:, :, 0].ravel(), -faces[:, :, 2].ravel(), faces[:, :, 1].ravel() + DATUM))
        chunks[tag].append(p)
    for kind, records in chunks.items():
        p = np.vstack(records)
        add(kind, kind, p, np.arange(len(p)).reshape(-1, 3))
    # Centre lines follow the active support in the runtime profile, not the
    # ground beneath a bridge. Break the stroke at unknown or roof-only hits.
    paths = defaultdict(list)
    for key, title, width, kind, line, queries in live.doc["profiles"]:
        last = None
        for d, x, z, y, face, bed, wet in queries:
            xyz = [x, -z, y + DATUM]
            if not face or "roof" in face or wet:
                last = None
                continue
            if last and abs(last[2] - xyz[2]) < 0.55:
                token = name(int((x + last[0]) // (2 * EDGE)), int((-z + last[1]) // (2 * EDGE)))
                paths[token].append(
                    [key, "walk" if kind in ["path", "footway", "steps"] else "lane", last, xyz]
                )
            last = xyz
    for k, a in buckets.items():
        np.savez(out / (k + ".npz"), **a)
    write(
        out / "groups.json",
        dict(
            schema=1,
            sources=totals,
            layout=sha(layout),
            groups=dict(ranges),
            attach={name(*key): sorted({name(*key), *s}) for key, s in halo.items() if key in cells},
            paths=paths,
        ),
    )
    print(
        "buckets",
        len(buckets),
        "triangles",
        sum(v[1] for v in totals.values()),
        "paths",
        sum(map(len, paths.values())),
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for k in ["layout", "ground", "snapshot", "out"]:
        p.add_argument(k, type=Path)
    p.add_argument("--review", type=Path, help="explicit compatibility review if the checkout changed")
    a = p.parse_args()
    pack(a.layout, a.ground, Snapshot(a.snapshot), a.out, a.review)
