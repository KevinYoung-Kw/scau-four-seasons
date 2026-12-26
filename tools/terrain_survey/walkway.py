# SPDX-License-Identifier: GPL-3.0-only
"""Rejoin the two clipped ends of the 1.9 m path across the tributary.
Source R74 documents continuity but predates the active bank grading. Its
elevation here is not an as-built deck level. Use the two installed seam
edges, plus a small design camber. Keep the water bed and the channel live.
"""

import itertools
import math

import numpy as np
from game_relief import FACES
from section import Packet, read

PAGE = "bbabc238a88025e1"
CHUNK = 2
FACES_IN = [233, 235, 241, 226, 208, 212]
WAY = "1492124755.0"
KIND = "relief-walk-deck"


def edge(tri, east):
    order = np.argsort(tri[:, 0])
    side = tri[order[-2:] if east else order[:2]]
    return side[np.argsort(side[:, 2])]


def attach(header, packet, capture):
    src = Packet(packet)
    for x, z in ((-355.338, 344.2), (-356.178, 344.16)):
        rows = src.column(x, -z)
        if (
            not any(r["layer"] == "oldRoad" and r["id"] == "X-03Y-03 / foot" for r in rows)
            or not any(r["layer"] == "water" for r in rows)
            or not any(r["layer"] == "oldRoad" and "river_1147537347" in r["id"] for r in rows)
        ):
            raise ValueError("unconfirmed R74 crossing")
    labels = read(capture / "visible.json")
    data = np.memmap(capture / "visible.bin", dtype=FACES, mode="r")
    first = 0
    for page, chunk, layer, fragment, _, n in labels:
        if page == PAGE and chunk == CHUNK and layer == 0:
            fragment_data = data[first : first + n]
            break
        first += n
    else:
        raise ValueError("missing crossing page")
    triangles = []
    for face in FACES_IN:
        row = fragment_data[fragment_data["face"] == face]
        if len(row) != 1 or list(row[0]["ink"]) != [170, 148, 122, 0]:
            raise ValueError("bank pavement no longer matches")
        triangles.append(row["p"][0].astype(float))
    left, right = edge(triangles[0], True), edge(triangles[4], False)
    for chord in (left, right):
        if abs(np.diff(chord[:, 2])[0] - 1.9) > 0.01 or abs(np.diff(chord[:, 0])[0] + 0.4) > 0.01:
            raise ValueError("bank seam changed")
    if not np.allclose(right[:, 0] - left[:, 0], 2.3, atol=0.01):
        raise ValueError("channel width changed")
    parts = []
    for t in np.linspace(0, 1, 9):
        section = left * (1 - t) + right * t
        section[:, 1] += 0.052 * 4 * t * (1 - t)
        parts.append(np.rint(section * 100).astype(int))
    deck = []
    for a, b in itertools.pairwise(parts):
        deck.extend([[a[0], a[1], b[0]], [b[0], a[1], b[1]]])
    # The existing visible bank aprons already cover the path. Restore
    # support only: duplicating those render faces would introduce flicker.
    points = np.concatenate((np.asarray(deck), np.rint(np.array(triangles) * 100).astype(int)))
    normal = np.cross(points[:, 1] - points[:, 0], points[:, 2] - points[:, 0])
    if np.any(normal[:, 1] <= 0) or np.max(np.linalg.norm(normal[:, [0, 2]], axis=1) / normal[:, 1]) > 0.18:
        raise ValueError("inverted or steep crossing")
    x0, _y0, z0 = points.min(axis=(0, 1)) / 100
    x1, _y1, z1 = points.max(axis=(0, 1)) / 100
    tx, tz = math.floor(x0 / 32), math.floor(z0 / 32)
    header.update(
        supports=[KIND],
        pages=[[tx, tz, KIND, len(points), math.floor(x0), math.floor(z0), math.ceil(x1), math.ceil(z1)]],
        materials={KIND: "stone"},
    )
    header["relief"]["span"] = {
        "page": PAGE,
        "chunk": CHUNK,
        "fragment": fragment,
        "faces": FACES_IN,
        "way": WAY,
        "channel": "river_1147537347",
        "key": f"surface.{KIND}.{tx}.{tz}",
        "count": len(deck),
        "seams": np.round(np.concatenate((left, right)), 3).tolist(),
    }
    local = points - [tx * 3200, 0, tz * 3200]
    if abs(local).max() >= 32768:
        raise ValueError("crossing outside contact page")
    soa = local.reshape(-1, 9).T.astype("<i2").copy().view("u1")
    return soa.reshape(9, -1, 2).transpose(0, 2, 1).tobytes()
