# SPDX-License-Identifier: MIT
"""Read the same immutable graded Blender primitives as the live renderer."""

import gzip
import hashlib
import json
import struct
from pathlib import Path

import numpy as np
from fixed import require


def mounted_grades(layers, root):
    # Use the same signed packet as the runtime. Never mutate the canonical
    # Blender survey or silently bake a stale GLB at its original elevation.
    result = {}
    for ref in layers:
        if ref["path"] != "campus/relief.bin.gz":
            continue
        data = (Path(root) / "public" / ref["path"]).read_bytes()
        require(
            len(data) == ref["bytes"]
            and hashlib.sha256(data).hexdigest() == ref["sha256"],
            "Stale relief for aerial",
        )
        raw = gzip.decompress(data)
        size = struct.unpack_from("<I", raw)[0]
        packet = json.loads(raw[4 : 4 + size])
        require(packet.get("name") == "relief", "Invalid aerial relief")
        for row in packet["relief"].get("graded", []):
            table = result.setdefault(row["asset"], {})
            require(
                row["part"] not in table
                and packet["models"][row["asset"]] == row["sha256"],
                "Duplicate or unsigned grade",
            )
            table[row["part"]] = row
    return result


def apply_grade(part, spec, digest):
    require(
        not part.repeated
        and spec["sha256"] == digest
        and len(part.local) == spec["vertices"],
        "Changed grade source",
    )
    if "lamp" in spec:
        # A source groups several posts in one indexed primitive. Moving
        # the primitive itself would move every post in the district.
        post, x, y, z, dx, dy, dz = spec["lamp"]
        start = 360 * post
        end = start + 360
        inside = (part.index >= start) & (part.index < end)
        require(
            not spec["rows"]
            and spec["part"] == part.node["name"] == spec["asset"] + "-lamp-0"
            and not len(part.local) % 360
            and 0 <= start < end <= len(part.local)
            and 0 < dx * dx + dz * dz <= 200**2
            and abs(dy) <= 20
            and np.all(inside.all(1) == inside.any(1))
            and np.unique(part.index[inside]).size == 360,
            "Changed street lamp group",
        )
        body = part.local[start:end]
        bottom = body[body[:, 1] < np.min(body[:, 1]) + 0.001]
        require(
            len(bottom) >= 10
            and np.max(abs(bottom.mean(0) * 100 - [x, y, z])) <= 0.501,
            "Stale lamp foot",
        )
        body += np.array([dx, dy, dz]) * 0.01
        return
    if "retired" in spec:
        n, total = spec["retired"]
        require(
            not spec["rows"]
            and 0 < n < total == len(part.index)
            and n <= 256
            and not np.intersect1d(part.index[:n], part.index[n:]).size,
            "Changed road remnant",
        )
        # Same original addresses as the renderer, without any raster area.
        part.index = part.index.copy()
        part.index[:n, 1:] = part.index[:n, :1]
        return
    rows = np.asarray(spec["rows"], dtype=np.int64)
    i = rows[:, 0]
    require(
        np.all((0 <= i) & (i < len(part.local))) and np.all(np.diff(i) > 0),
        "Corrupt grade indices",
    )
    require(
        np.max(abs(part.local[i] * 1000 - rows[:, 1:4])) <= 0.501,
        "Stale graded position",
    )
    part.local[i, 1] = rows[:, 4] * 0.001
    if "weld" in spec:
        seam = np.asarray(spec["weld"], dtype=np.int64)
        k = seam[:, 0]
        require(
            np.max(abs(part.local[k] * 1000 - seam[:, 1:4])) <= 0.501
            and not np.intersect1d(i, k).size,
            "Changed bank seam",
        )
        part.local[k] = seam[:, 4:] * 1e-6
