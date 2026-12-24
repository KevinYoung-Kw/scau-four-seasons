# SPDX-License-Identifier: GPL-3.0-only
"""Reconcile a later runtime snapshot with the modelling desk, plus local evidence.
A world may change while terrain inputs do not. Keep the complete receipts separate.
"""

from collections import Counter
import argparse
import numpy as np
from pathlib import Path

from ground import read, write, sha, table, DATUM, height, Snapshot
from lattice import name, EDGE


def frame(coords):
    x, z = coords
    return name(int(x // EDGE), int((-z) // EDGE))


def receipts(old, new):
    # Binary support bytes, field names, every resolved path and every sample.
    a, b = old.doc, new.doc
    same = a["archive"] == b["archive"] and a["items"] == b["items"]
    profile = a["profiles"] == b["profiles"]
    aa = {row[0]: row[1:] for row in a["profiles"]}
    bb = {row[0]: row[1:] for row in b["profiles"]}
    roads = sorted(k for k in set(aa) | set(bb) if aa.get(k) != bb.get(k))
    fields = sorted(
        key
        for key in set(old.by_key) | set(new.by_key)
        if key not in old.by_key
        or key not in new.by_key
        or old.by_key[key]["format"] != new.by_key[key]["format"]
        or not np.array_equal(old.field(key, "u1"), new.field(key, "u1"))
    )
    signature = all(a[k] == b[k] for k in ["x", "z", "step", "height", "width", "atlas", "tile"])
    return dict(
        reusable=same and profile and signature,
        geometrySame=signature,
        archivesSame=same,
        routesSame=profile,
        changedRoads=roads,
        changedFields=fields,
        previous=old.source(),
        current=new.source(),
        note="仅比较已登记的地形、支撑与路网。新场景实体、水下挖深和减速带另测。",
    )


def corridor(q):
    levels = q.get("levels", [])
    if any(v["id"].startswith("arena.garage.ramp.") for v in levels):
        return "车库坡道开口"
    if any(v["id"].startswith(("arena.garage.stairs", "arena.garage.step.")) for v in levels):
        return "车库楼梯开口"
    if q["state"] == "no-contact-in-window":
        return "核对岸线" if q.get("wet") else "需查高差"
    if q["state"] == "check-clearance":
        return "核对净空"
    if q["state"] != "point-clear":
        raise ValueError("unknown support classification")
    return "单点可站立"


def review(data, active, proof, out):
    if active.doc["world"] != data["world"] or data["world"] != proof["world"]:
        raise ValueError("stale physical review")
    checked = []
    paths = {row[0]: row[5] for row in active.doc["profiles"]}
    expected = {
        (key, i)
        for key, _, _, kind, _, pts in active.doc["profiles"]
        for i, p in enumerate(pts)
        if not p[4] or "roof" in p[4] or p[6] or (i and kind != "steps" and abs(pts[i - 1][3] - p[3]) > 0.32)
    }
    for q in data["checks"]:
        slot = (q["id"], q["i"])
        if slot not in expected:
            raise ValueError("unexpected or duplicate physical sample")
        expected.remove(slot)
        pt = paths[q["id"]][q["i"]]
        if q["m"] != pt[0] or q["x"] != pt[1] or q["z"] != pt[2]:
            raise ValueError("wrong path station")
        q["wet"] = bool(pt[6])
        q["reason"] = corridor(q)
        checked.append(
            dict(
                id=q["id"],
                distance=round(q["m"], 2),
                east=round(q["x"], 3),
                north=round(-q["z"], 3),
                tile=frame([q["x"], q["z"]]),
                nominalZ=round(q["grade"] + DATUM, 3),
                measuredZ=round(q["contactY"] + DATUM, 3) if q["contactY"] is not None else "",
                host=q["contact"],
                why=q["reason"],
                lower=" | ".join(f"{p['id']} @ {p['y'] + DATUM:.3f}" for p in q.get("levels", [])),
            )
        )
    if expected:
        raise ValueError("incomplete physical review")
    table(
        out / "physics.csv",
        checked,
        dict(
            id="道路",
            distance="里程米",
            east="东米",
            north="北米",
            tile="区块",
            nominalZ="尝试Z",
            measuredZ="支撑Z",
            host="物理宿主",
            why="单点判读",
            lower="邻层证据 · Blender Z",
        ),
    )
    return dict(
        checked=len(checked),
        counts=dict(Counter(q["why"] for q in checked)),
        distinctRoads=len({q["id"] for q in checked}),
        rows=data["checks"],
    )


def grade(live, grid, extra, out):
    """Simulate the export quantisation (different origins!) as a check only."""
    base = live.grid
    r, c = np.indices(base.shape)
    x, y = live.a + c * live.step, -live.b - r * live.step
    delta = np.rint(height(grid["delta"], x, y) * 0.1).astype(np.int32)
    after = base.astype(np.int32) + delta
    if np.any((after < -32768) | (after > 32767)):
        raise ValueError("outside cm range")
    d = live.doc

    def compare(x, z):
        i = (z - d["z"]) / d["step"]
        j = (x - d["x"]) / d["step"]
        r = np.clip(i.astype(int), 0, delta.shape[0] - 2)
        c = np.clip(j.astype(int), 0, delta.shape[1] - 2)
        u = j - c
        v = i - r
        a, b, h, p = delta[r, c], delta[r, c + 1], delta[r + 1, c], delta[r + 1, c + 1]
        return a + (b - a) * u + (h - a) * v + (a - b - h + p) * np.maximum(0, u + v - 1)

    samples = np.array([[q[1], q[2]] for row in live.doc["profiles"] for q in row[5]])
    err = np.abs(compare(*samples.T))
    row, col = np.nonzero(live.holes)
    ring = np.max(abs(delta[row[:, None] + [0, 0, 1, 1], col[:, None] + [0, 1, 0, 1]]), initial=0)
    carve = np.array(extra["grid"], dtype=int)
    if len(carve):
        if (base.ravel()[carve[:, 0]] != carve[:, 1]).any() or np.any(delta.ravel()[carve[:, 0]]):
            raise ValueError("water bed would move")
    if np.any(delta[live.wet != 0]) or ring or np.any(err > 1e-6):
        raise ValueError("contact change in trial")
    # A tree's ID in this file belongs to this exact snapshot only.
    trees = live.trees
    shifts = compare(trees[:, 0].astype(float), trees[:, 2].astype(float))
    src = height(grid["delta"], trees[:, 0], -trees[:, 2])
    raster = np.abs(src) >= 0.5
    exported = np.abs(shifts) > 0.05
    records = []
    for i in np.flatnonzero(raster | exported):
        x, y, z = map(float, trees[i, :3])
        records.append(
            dict(
                index=int(i),
                east=round(x, 3),
                north=round(-z, 3),
                rootZ=round(y + DATUM, 3),
                tile=frame([x, z]),
                blender=round(float(src[i]) * 0.001, 5),
                runtime=round(float(shifts[i]) * 0.01, 5),
                source=bool(raster[i]),
                export=bool(exported[i]),
            )
        )
    table(
        out / "tree-contact.csv",
        records,
        dict(
            index="当前快照树序号",
            east="东向米",
            north="北向米",
            rootZ="原根部Z",
            tile="区块",
            blender="Blender土面增量米",
            runtime="游戏格网增量米",
            source="原格网需复查",
            export="重采样后需复查",
        ),
    )
    return dict(
        treeCandidates=len(records),
        sourceTrees=int(raster.sum()),
        bothTrees=int((raster & exported).sum()),
        cmNodes=int(np.count_nonzero(delta)),
        roadSamples=len(samples),
        maxRoadDeltaCm=round(float(err.max()), 6),
        gapVerticesMaxDeltaCm=int(ring),
        wetVertices=int(live.wet.sum()),
        carved=len(carve),
        subCellTriggers=int(np.count_nonzero(abs(shifts) > 0.05)),
        waterMaxDeltaCm=0,
        installedStaticBodies=len(extra["objects"]),
        basins=len(extra["water"]),
        note="在游戏格网原点和厘米精度下重采样后检查差值。未把试算值写回线上或客户端。",
    )


def main(a):
    active = Snapshot(a.current)
    compatible = receipts(Snapshot(a.original), active)
    a.out.mkdir(exist_ok=False, parents=True)
    write(a.out / "compatibility.json", compatible)
    if not compatible["reusable"]:
        raise ValueError("rebuild and compare impacted tiles, see compatibility.json")
    extra = read(a.bodies)
    if extra["world"] != active.doc["world"]:
        raise ValueError("different body registration")
    doc = review(read(a.review), active, extra, a.out)
    origin = read(a.grid / "report.json")
    if origin["stored"] != sha(a.grid / "elevation.npz") or origin["live"] != compatible["previous"]:
        raise ValueError("grid and snapshot do not match")
    with np.load(a.grid / "elevation.npz") as grid:
        test = grade(active, grid, extra, a.out)
    write(
        a.out / "second-pass.json",
        dict(compatibility=compatible, physics=doc, export=test, trees=sha(a.out / "tree-contact.csv")),
    )
    print("review", doc["counts"])
    print("layers", test)


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    for k in ["original", "current", "grid", "bodies", "review", "out"]:
        cli.add_argument(k, type=Path)
    main(cli.parse_args())
