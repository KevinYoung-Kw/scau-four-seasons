# SPDX-License-Identifier: GPL-3.0-only
"""Independent repeatable off-grid probes on two mounted authoring captures."""

import argparse
from pathlib import Path

import numpy as np
from game_relief import TARGET, field
from review_relief import changed_cells, compare_probes, measure, read_grade
from survey import write


def jitter(delta, frame, seed, count, streets=()):
    """Cover all changed cells, even a corner missed by the one-metre probes."""
    r,c,street=changed_cells(delta, streets)
    if not len(r) or seed < 0 or count < 1:
        raise ValueError("expected changed cells, non-negative seed and positive sample count")
    rng = np.random.Generator(np.random.PCG64(seed))
    samples = np.repeat(np.stack([c, r], axis=1), count, axis=0)
    xy = [frame["x"], frame["z"]] + frame["cell"] * (samples + rng.random(samples.shape))
    active = (np.abs(field(delta, xy[:, 0], xy[:, 1], frame)) > 1e-5) | np.repeat(street, count)
    if not active.any():
        raise ValueError("no active probes")
    return xy[active]


def compare(before, after, seed, count, previous=None):
    base, grid, trees = read_grade(before)
    result, bed, roots = read_grade(after)
    frame = base["frame"]

    def verify(meta, directory, stems):
        if any(meta[k] != base[k] for k in ("contact", "geometry", "navigation", "frame", "rect", "step")):
            raise ValueError("unrelated captures")
        if not meta["layers"] or meta["layers"][-1]["path"] != TARGET or meta["layers"][:-1] != base["layers"]:
            raise ValueError("expected one relief layer over the same base")
        from street_fixtures import verify_trees
        from street_grade import verify as verify_street
        surface=read_grade(directory)[1]
        verify_trees(before,directory,trees,stems,frame,grid,surface)
        return verify_street(before,directory,frame,grid,surface)

    cells=verify(result, after, roots)
    delta = bed.astype("i4") - grid
    moved = abs(trees[:, 1] - roots[:, 1]) > 1e-5
    samples = jitter(delta, frame, seed, count, cells)

    def distances(directory, surface, stems):
        return measure(directory, frame, surface, stems, delta, moved, samples)[1]

    after_y = distances(after, bed, roots)

    def report(past):
        out = compare_probes(samples, past, after_y)
        del out["spacingM"]
        out["neither"] = len(samples) - out["shared"] - out["beforeOnly"] - out["afterOnly"]
        if not out["shared"]:
            raise ValueError("no visible soil in common")
        return out

    comparison = {
        "roadCells":len(cells),
        "base": base["authoringWorld"],
        "world": result["authoringWorld"],
        "method": "PCG64 XZ uniform per changed cell, nonzero coarse delta or revised fine cell, nearest captured WSP soil",
        "seed": seed,
        "perCell": count,
        "public": report(distances(before, grid, trees)),
    }
    if previous:
        meta, earlier, plants = read_grade(previous)
        verify(meta, previous, plants)
        if not np.array_equal(earlier, bed) or not np.array_equal(plants, roots):
            raise ValueError("previous trial changed the contact bed or tree placement")
        comparison["trialWorld"] = meta["authoringWorld"]
        comparison["trial"] = report(distances(previous, earlier, plants))
    return comparison


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", type=Path)
    parser.add_argument("client", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--seed", type=int, required=True)
    parser.add_argument("--per-cell", type=int, default=12)
    parser.add_argument("--previous", type=Path)
    args = parser.parse_args()
    data = compare(args.base, args.client, args.seed, args.per_cell, args.previous)
    write(args.out, data)
    print({key: value for key, value in data["public"].items() if key != "review"})
