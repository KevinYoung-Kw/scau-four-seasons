# SPDX-License-Identifier: GPL-3.0-only
"""Verify witnessed exposed roots before admitting nearby interior soil.

Source keys identify the patch, never a replacement elevation. Raised boxes,
trees moved by a new parcel, multi-level surfaces, roads, wet cells and cuts
do not qualify. Keep a log even when a replacement already closed the gap.
"""

from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from game_relief import SOIL
from section import hit
from soil_patch import locked_sites
from survey import read


def witnesses(surface, blocks, frame, capture, expected):
    trees = np.fromfile(capture / "forest.f32", "<f4").reshape(-1, 6)
    refs = {(page, chunk, first): k for k, (page, chunk, lod, first, *_) in enumerate(blocks) if lod == 0}
    raw = surface.raw
    xyz = surface.points
    selected = np.zeros(len(raw), bool)
    log = []
    sites = read(Path(__file__).with_name("planting_verges.json"))
    index = cKDTree(xyz[:, :, ::2].reshape((-1, 2)))
    for rec in sites:
        row = rec["tree"]
        x, z = rec["xz"]
        page, chunk, first, face = rec["soil"]
        radius = rec["radius"]
        k = refs.get((page, chunk, first))
        record = {"site": rec["place"], "tree": row}
        log.append(record)
        if k is None or row >= len(trees) or max(abs(trees[row, ::2][:2] - [x, z])) > 0.0002:
            record["status"] = "source-changed"
            continue
        if radius <= 0 or radius > 9:
            raise ValueError("invalid tree review neighbourhood")
        point = trees[row, :3].astype(float)
        if abs(expected(point[None, :])[0] - point[1]) > 0.115 or locked_sites(capture, frame, {row: point}):
            record["status"] = "another-level"
            continue
        nearby = np.unique(np.array(index.query_ball_point([x, z], radius + 12), dtype=int) // 3)
        at = xyz[nearby][:, :, (0, 2, 1)]
        found, levels = hit(at, x, z)
        ids = raw[nearby[found]]
        labels = surface.v[ids]
        if (
            len(ids) != 1
            or surface.chunks[ids[0]] != k
            or labels["face"][0] != face
            or labels["ink"][0, 3] not in SOIL
        ):
            record["status"] = "overlap-or-new-owner"
            continue
        d = round(float(point[1] - levels[0]), 5)
        record["baseClearanceM"] = d
        if not 0.075 < d < 1.95:
            record["status"] = "outside-review-band"
            continue
        focus = np.unique(np.array(index.query_ball_point([x, z], radius), dtype=int) // 3)
        selected[focus] = True
        record.update(status="verified", faces=len(focus))
    return selected, log
