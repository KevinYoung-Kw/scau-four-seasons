# SPDX-License-Identifier: GPL-3.0-only
"""Replay Huashan verge checks against the mounted triangle tape."""

import numpy as np
from foot_slope import perimeter
from game_relief import ENGINE, FACES
from grade_surface import Grade
from survey import read

# Locations independently reached with the player capsule on the old slope.
# Keep these outside the fitting code. No fitting stage reads the probes.
PROBES = ENGINE / "scripts/inspection/sitefit/verge-probes.json"


def faces(folder):
    blocks = read(folder / "visible.json")
    (index,) = [i for i, row in enumerate(blocks) if row[:5] == ["7997b193e9d3e16b", 5, 0, 4717, 317]]
    start = sum(row[-1] for row in blocks[:index])
    tape = np.memmap(folder / "visible.bin", mode="r", dtype=FACES)
    part = tape[start : start + blocks[index][-1]]
    return part[np.isin(part["face"], [0, 1, 2, 4, 6, 7, 8, 9, 47, 60, 61, 64, 65])]


def review_verge(base, client):
    from review_relief import metrics, read_grade, tree_support

    before, after = faces(base), faces(client)
    if len(before) != 13 or len(after) <= len(before):
        raise ValueError("Missing west verge")
    for row in before:
        group = after[after["face"] == row["face"]]
        if len(group) % 2 != 1 or not np.all(group["ink"] == row["ink"]):
            raise ValueError("Changed verge owner or finish")
    original, fitted = (rows["p"].astype(float) for rows in (before, after))
    if perimeter(original) != perimeter(fitted):
        raise ValueError("Verge no longer welded to the original kerb")
    cross = np.cross(fitted[:, 1] - fitted[:, 0], fitted[:, 2] - fitted[:, 0])
    if np.any(cross[:, 1] <= 1e-5) or np.any(np.linalg.norm(cross[:, ::2], axis=1) > 1.16 * cross[:, 1]):
        raise ValueError("Collapsed triangle or sharp verge")
    meta, grid, _ = read_grade(client)
    grade = Grade(client, meta["frame"], grid)
    points = np.array([[x, 0, z] for x, z in read(PROBES)])
    points[:, 1] = grade(points)
    old, current = [tree_support(t, points, upper=True)[0] for t in (original, fitted)]
    if not np.isfinite(current).all() or np.max(abs(current)) > .04:
        raise ValueError("Visible verge diverged from the standing surface")
    return {"original": metrics(old), "fitted": metrics(current), "faces": len(after), "outerEdges": len(perimeter(fitted))}
