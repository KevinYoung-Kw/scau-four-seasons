# SPDX-License-Identifier: GPL-3.0-only
"""Compare final client geometry, tree roots and the mounted contact heightfield.

A surface offset is a triage lead. A location can have an intentional bank,
a road cap or a roof. Keep source addresses; never automatically move an object
or replace a player's actual support by the highest visible sample.
"""

import argparse
from pathlib import Path

import numpy as np
import shapely as sh
from game_relief import FACES, SOIL, TARGET, field
from section import hit
from survey import read, write


def metrics(values):
    v = np.abs(values[np.isfinite(values)])
    return {
        "samples": len(v),
        "missing": int(values.size - len(v)),
        "over8cm": int(np.count_nonzero(v > 0.08)),
        "over16cm": int(np.count_nonzero(v > 0.16)),
        "medianP95MaxM": [round(float(x), 5) for x in np.quantile(v, [0.5, 0.95, 1])] if len(v) else [],
    }


def read_grade(root):
    f = read(root / "capture.json")
    if not f.get("authoringWorld"):
        raise ValueError("client authoring capture required")
    frame = f["frame"]
    grid = np.fromfile(root / "survey.i16", "<i2").reshape(frame["rows"], frame["cols"])
    trees = np.fromfile(root / "forest.f32", "<f4").reshape(-1, 6)
    return f, grid, trees


def tree_support(points, trees, *, upper=False):
    """Strict planar coverage, even for narrow triangles and long page cuts."""
    missing = np.full(len(trees), np.nan)
    cover = np.zeros(len(trees), int)
    # Query the root tree in bounded batches, not an index over a million
    # triangles. Test actual barycentric support after the envelope query.
    plan = sh.STRtree(sh.points(trees[:, (0, 2)]))
    for start in range(0, len(points), 50000):
        part = points[start : start + 50000]
        rect = part[:, :, (0, 2)]
        lo, hi = rect.min(1) - 0.0001, rect.max(1) + 0.0001
        faces, ids = plan.query(sh.box(lo[:, 0], lo[:, 1], hi[:, 0], hi[:, 1]))
        if not ids.size:
            continue
        valid, y = hit(part[faces][:, :, (0, 2, 1)], trees[ids, 0], trees[ids, 2])
        owners = ids[valid]
        distance = trees[owners, 1] - y
        np.add.at(cover, owners, 1)
        if upper:
            # A joined street has one exposed top. Retain the highest
            # verified face of that storey, including clipped side strips.
            np.fmin.at(missing, owners, distance)
            continue
        # Several pieces can be identical at an edge. A stem at a flower
        # bed should be checked against its nearest soil surface only.
        order = np.argsort(np.abs(distance), kind="stable")
        _, first = np.unique(owners[order], return_index=True)
        keep = order[first]
        k = owners[keep]
        old = missing[k]
        missing[k] = np.where(~np.isfinite(old) | (abs(old) > abs(distance[keep])), distance[keep], old)
    return missing, cover


def changed_cells(change, streets=()):
    """Include 50 cm edits even inside a 2 m cell with four unchanged corners."""
    mask=change!=0
    active=mask[:-1,:-1]|mask[1:,:-1]|mask[:-1,1:]|mask[1:,1:]
    fine=np.zeros_like(active)
    if len(streets):
        row,col=np.divmod(np.asarray(streets),change.shape[1])
        if np.any((row<0)|(col<0)|(row>=active.shape[0])|(col>=active.shape[1])):
            raise ValueError("invalid road sample cell")
        fine[row,col]=True
    r,c=np.nonzero(active|fine)
    return r,c,fine[r,c]


def fixed_probes(change, frame, streets=()):
    """Same horizontal rays in both bakes. No extra weight for split faces.

    Sample the four square metres of a changed 2m cell independently.
    Off-centre offsets avoid the regular edges of both triangle lattices.
    """
    if frame["cell"] != 2:
        raise ValueError("expected two-metre capture")
    r,c,street=changed_cells(change, streets)
    x = frame["x"] + np.repeat(c * 2, 4) + np.tile([0.47, 0.47, 1.47, 1.47], len(c))
    z = frame["z"] + np.repeat(r * 2, 4) + np.tile([0.61, 1.61, 0.61, 1.61], len(c))
    active = (np.abs(field(change, x, z, frame)) > 1.0e-5) | np.repeat(street, 4)
    return np.stack([x[active], z[active]], axis=1)


def compare_probes(probes, before, after):
    a, b = np.isfinite(before), np.isfinite(after)
    common = a & b
    # The visible grade and the collision surface are assessed separately
    # from navigation. A disappearing face may have become authored paving.
    order = np.argsort(np.where(common, -abs(after), np.inf), kind="stable")
    review = [
        {
            "xz": probes[i].round(3).tolist(),
            "beforeM": round(float(before[i]), 4),
            "afterM": round(float(after[i]), 4),
        }
        for i in order[:32]
        if common[i] and abs(after[i]) > 0.08
    ]
    return {
        "spacingM": 1,
        "probes": len(probes),
        "shared": int(common.sum()),
        "beforeOnly": int((a & ~b).sum()),
        "afterOnly": int((b & ~a).sum()),
        "before": metrics(before[common]),
        "after": metrics(after[common]),
        "review": review,
    }


def measure(root, frame, grid, trees, change, moved, probes):
    blocks = read(root / "visible.json")
    mesh = np.memmap(root / "visible.bin", mode="r", dtype=FACES)
    if sum(row[-1] for row in blocks) != len(mesh):
        raise ValueError("missing visible triangles")
    end = np.cumsum([row[-1] for row in blocks])
    solid = np.repeat([r[2] == 0 for r in blocks], [r[-1] for r in blocks])
    take = np.flatnonzero(solid & np.isin(mesh["ink"][:, 3], SOIL))
    points = mesh["p"][take].astype(float)
    soil, coverage = tree_support(points, trees.astype(float))

    def values(a, p):
        return field(a, p[..., 0], p[..., 2], frame) * 0.01

    middle = points.mean(1)
    active = np.any(abs(values(change, points)) > 1.0e-8, axis=1) | (abs(values(change, middle)) > 1.0e-8)
    from grade_surface import Grade

    grade = Grade(root, frame, grid)
    samples = middle[active]
    offset = samples[:, 1] - grade(samples)
    rays = np.insert(probes, 1, 0.0, axis=1)
    rays[:, 1] = grade(rays)
    gap, _ = tree_support(points, rays)
    selected = take[active]
    records = []
    for k in np.flatnonzero(abs(offset) > 0.08):
        j = selected[k]
        key, chunk, _, first, *_ = blocks[np.searchsorted(end, j, side="right")]
        data = mesh[j]
        records.append(
            {
                "page": key,
                "chunk": chunk,
                "first": first,
                "face": int(data["face"]),
                "ink": int(data["ink"][3]),
                "point": np.round(samples[k], 4).tolist(),
                "offsetM": round(float(offset[k]), 5),
            }
        )
    roots = [
        {
            "tree": int(i),
            "point": np.round(trees[i, :3].astype(float), 4).tolist(),
            "moved": bool(moved[i]),
            "hits": int(coverage[i]),
            "offsetM": None if not np.isfinite(soil[i]) else round(float(soil[i]), 5),
        }
        for i in np.flatnonzero(~np.isfinite(soil) | (abs(soil) > 0.08))
    ]
    return {
        "soil": metrics(offset),
        "roots": metrics(soil),
        "movedRoots": metrics(soil[moved]),
        "candidates": sorted(records, key=lambda r: -abs(r["offsetM"])),
        "rootReview": roots,
    }, -gap


def review(before, after):
    base, grid, trees = read_grade(before)
    result, bed, roots = read_grade(after)
    if any(base[k] != result[k] for k in ("contact", "geometry", "navigation", "frame", "rect", "step")):
        raise ValueError("unrelated captures")
    if (
        not result["layers"]
        or result["layers"][-1]["path"] != TARGET
        or result["layers"][:-1] != base["layers"]
    ):
        raise ValueError("comparison needs one added relief layer")
    from review_courts import court_joins, review_courts
    from review_verge import review_verge
    from street_fixtures import verify_trees
    from street_grade import verify

    changes = verify(before, after, base["frame"], grid, bed)
    delta = bed.astype("i4") - grid
    moved = abs(trees[:, 1] - roots[:, 1]) > 1.0e-5
    verify_trees(before,after,trees,roots,base["frame"],grid,bed)
    probes = fixed_probes(delta, base["frame"], changes)
    old, past = measure(before, base["frame"], grid, trees, delta, moved, probes)
    new, current = measure(after, base["frame"], bed, roots, delta, moved, probes)
    return {
        "parent": base["authoringWorld"],
        "world": result["authoringWorld"],
        "packet": result["layers"][-1]["sha256"],
        "changed": int(np.count_nonzero(delta)),
        "roadCells": len(changes),
        "moved": int(moved.sum()),
        "before": old,
        "after": new,
        "courts": review_courts(after),
        "courtJoins": court_joins(before, after),
        "walkVerge": review_verge(before, after),
        "fixed": compare_probes(probes, past, current),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", type=Path)
    parser.add_argument("client", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    data = review(args.base, args.client)
    write(args.out, data)
    for label in ("before", "after"):
        print(label, {k: data[label][k] for k in ("roots", "movedRoots", "soil")})
