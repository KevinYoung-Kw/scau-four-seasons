# SPDX-License-Identifier: GPL-3.0-only
"""Temporary authoring reservations. The assembled parent decides tree positions.
Check source faces, the underlying bed and tree records independently.
"""

import hashlib
import re
from collections import defaultdict

import numpy as np

from survey import ROOT, read

FILE = ROOT / "engine/scripts/inspection/library/terrain-owners.json"


def reservations(rows=None):
    entries = read(FILE) if rows is None else rows
    used, pages, names = set(), set(), set()
    if not isinstance(entries, list):
        raise TypeError("bad reservation list")
    for claim in entries:
        name, box = claim["owner"], claim["bounds"]
        if (
            not re.fullmatch(r"[a-z][a-z0-9.-]*", name)
            or name in names
            or len(box) != 4
            or not np.isfinite(box).all()
            or box[0] >= box[2]
            or box[1] >= box[3]
        ):
            raise ValueError("bad terrain reservation")
        names.add(name)
        for page in claim["pages"]:
            if not re.fullmatch(r"[a-f0-9]{16}", page) or page in pages:
                raise ValueError("bad or competing page reservation")
            pages.add(page)
        for index in claim["treeRows"]:
            if type(index) is not int or index < 0 or index in used:
                raise ValueError("bad or competing tree reservation")
            used.add(index)
    return entries


def members(trees, claim):
    x0, z0, x1, z1 = claim["bounds"]
    x, z = trees[:, 0], trees[:, 2]
    chosen = (x >= x0) & (x <= x1) & (z >= z0) & (z <= z1)
    for row in claim["treeRows"]:
        if row >= len(trees):
            raise ValueError("unknown reserved tree")
        chosen[row] = True
    return chosen


def tree_rows(trees, claims):
    return sorted({int(row) for entry in claims for row in np.flatnonzero(members(trees, entry))})


def snapshot(folder, claims, dtype):
    # Keep all fragments of a split source face, independent of other pages'
    # triangle counts. Include all LODs and neighbouring faces crossing a border.
    faces = np.memmap(folder / "visible.bin", dtype=dtype, mode="r")
    blocks = read(folder / "visible.json")
    ends = np.cumsum([b[-1] for b in blocks])
    if ends[-1] != len(faces):
        raise ValueError("incomplete visible mesh")
    result = {c["owner"]: defaultdict(hashlib.sha256) for c in claims}
    for start in range(0, len(faces), 65536):
        xyz = faces[start : start + 65536]["p"]
        x, z = xyz[:, :, 0], xyz[:, :, 2]
        xlo, xhi, zlo, zhi = x.min(1), x.max(1), z.min(1), z.max(1)
        for entry in claims:
            x0, z0, x1, z1 = entry["bounds"]
            ids = np.flatnonzero((xhi >= x0) & (xlo <= x1) & (zhi >= z0) & (zlo <= z1)) + start
            values = result[entry["owner"]]
            for i, k in zip(ids, np.searchsorted(ends, ids, "right")):
                page, chunk, lod, fragment, *_ = blocks[k]
                values[page, chunk, lod, fragment, int(faces[i]["face"])].update(faces[i].tobytes())
    return {name: {k: v.digest() for k, v in rows.items()} for name, rows in result.items()}


def review(base, client, dtype):
    claims = reservations()
    if not claims:
        return []
    frame = read(base / "capture.json")["frame"]
    if frame != read(client / "capture.json")["frame"]:
        raise ValueError("reservation frame differs")
    shape = frame["rows"], frame["cols"]
    trees, after = (np.fromfile(d / "forest.f32", "<f4").reshape(-1, 6) for d in (base, client))
    if trees.shape != after.shape:
        raise ValueError("tree table resized during bake")
    raw, bed = (np.fromfile(d / "survey.i16", "<i2").reshape(shape) for d in (base, client))
    start, end = (snapshot(d, claims, dtype) for d in (base, client))
    step = frame["cell"]
    x = frame["x"] + step * np.arange(shape[1])[None, :]
    z = frame["z"] + step * np.arange(shape[0])[:, None]
    checks = []
    for c in claims:
        name = c["owner"]
        a, b = start[name], end[name]
        x0, z0, x1, z1 = c["bounds"]
        mask = (x >= x0 - step) & (x <= x1 + step) & (z >= z0 - step) & (z <= z1 + step)
        protected = members(trees, c) | members(after, c)
        counts = {
            "nodesMoved": int(np.count_nonzero(mask & (raw != bed))),
            "rootsMoved": int(np.count_nonzero(protected & (trees != after).any(1))),
            "facesChanged": sum(a.get(k) != b.get(k) for k in set(a) | set(b)),
        }
        checks.append(
            {
                **c,
                "bufferedNodes": int(mask.sum()),
                "roots": int(protected.sum()),
                "faces": len(a),
                **counts,
                "clear": bool(a and mask.any() and not any(counts.values())),
            }
        )
    return checks
