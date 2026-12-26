# SPDX-License-Identifier: GPL-3.0-only
"""Reclaim dry bank vertices caught in the final row of a road survey.

An entry identifies geometry only. The elevations come from the *prior*
column of the installed roadbed. Updating the source or the bank requires
a fresh measurement. Never replace a contact grid with the old map's grid.
"""

import gzip
import json
from pathlib import Path

import numpy as np

from claims import reservations
from section import hit
from survey import read, sha

FILE = Path(__file__).with_suffix(".json")


def approved_height(before, lifted, current, surface):
    if current != lifted or not 0 < lifted - before <= 400:
        raise ValueError("shore no longer belongs to this road grade")
    if abs(before - surface * 100) > 16 or abs(current - surface * 100) < 100:
        raise ValueError("source does not establish a raised bank")
    return before


def inspect(capture, atlas, engine, frame, grid, delta, excluded, faces):
    from game_relief import SOIL

    meta = next(r for r in atlas["layers"] if r["path"] == "campus/roadbed.bin.gz")
    packet = engine / "public" / meta["path"]
    if sha(packet) != meta["sha256"]:
        raise ValueError("road source is not mounted")
    data = gzip.decompress(packet.read_bytes())
    table = json.loads(data[4 : 4 + int.from_bytes(data[:4], "little")])["roadbed"]
    road = {k: (old, new) for k, old, new in table["grid"]}
    mesh = np.memmap(capture / "visible.bin", mode="r", dtype=faces)
    pieces = {}
    end = 0
    for page, chunk, lod, first, _, size in read(capture / "visible.json"):
        if lod == 0:
            pieces[page, chunk, first] = (end, end + size)
        end += size
    if end != len(mesh):
        raise ValueError("shore geometry truncated")
    protected = reservations()
    out = {}
    step = frame["cell"]
    for profile in read(FILE):
        page = profile["page"]
        for entry in profile["nodes"]:
            x, z = entry["xz"]
            j, u = divmod(x - frame["x"], step)
            i, v = divmod(z - frame["z"], step)
            if u or v or not 0 < i < frame["rows"] - 1 or not 0 < j < frame["cols"] - 1:
                raise ValueError("shore vertex outside the measured lattice")
            k = i * frame["cols"] + j
            if (
                k in out
                or k not in road
                or excluded[i, j]
                or delta[i - 1 : i + 2, j - 1 : j + 2].any()
            ):
                raise ValueError("ineligible bank, overlapping edits or unknown parent")
            for claim in protected:
                x0, z0, x1, z1 = claim["bounds"]
                if page in claim["pages"] or (
                    x0 - step <= x <= x1 + step and z0 - step <= z <= z1 + step
                ):
                    raise ValueError("bank enters a reserved parcel")
            chunk, first, face = entry["soil"]
            if (page, chunk, first) not in pieces:
                raise ValueError("bank source missing")
            a, b = pieces[page, chunk, first]
            part = mesh[a:b]
            eligible = part[(part["face"] == face) & np.isin(part["ink"][:, 3], SOIL)]
            _, level = hit(eligible["p"].astype(float)[:, :, (0, 2, 1)], x, z)
            if len(level) != 1:
                raise ValueError("missing or ambiguous bank witness")
            prior = approved_height(*road[k], int(grid[i, j]), float(level[0]))
            out[k] = {
                "xz": [x, z],
                "soil": [page, chunk, first, face],
                "visibleM": round(float(level[0]), 5),
                "priorCM": prior,
                "roadCM": road[k][1],
            }
    return dict(sorted(out.items()))


def shelf(before, after, profile, base):
    """A dry shore can deepen the adjacent simulated shelf. Re-establish
    the unmodified carve in a second WaterField and bound the affected wet
    cells. A matching count cannot prove that a different lake is intact.
    """
    from game_relief import digest, packed

    if before["objects"] != after["objects"] or before["water"] != after["water"]:
        raise ValueError("unexpected building or water surface change")
    rows = profile.get("shore", [])
    if not rows:
        if before["grid"] != after["grid"]:
            raise ValueError("unexpected submerged terrain change")
        return []
    if after.get("priorShelf") != digest(packed(before["grid"])):
        raise ValueError("carved grid changed independently of the shore")
    frame = read(base / "capture.json")["frame"]
    n, cols = frame["rows"] * frame["cols"], frame["cols"]
    wet = np.unpackbits(
        np.fromfile(base / "water.u8", "u1"), bitorder="little", count=n
    )
    old = {i: (level, bed) for i, level, bed in before["grid"]}
    new = {i: (level, bed) for i, level, bed in after["grid"]}
    changes = []
    for k in sorted(set(old) | set(new)):
        if old.get(k) == new.get(k):
            continue
        if k not in new or k < 0 or k >= n or not wet[k]:
            raise ValueError("submerged correction left its wet grid")
        level, bed = new[k]
        source, earlier = old.get(k, (level, level))
        x = frame["x"] + k % cols * frame["cell"]
        z = frame["z"] + k // cols * frame["cell"]
        span = min(abs(x - q["xz"][0]) + abs(z - q["xz"][1]) for q in rows)
        if source != level or not 0 < earlier - bed <= 20 or span > 12:
            raise ValueError("unexpected wet level, extent or depth")
        changes.append(
            {"xz": [x, z], "levelCM": level, "beforeCM": earlier, "afterCM": bed}
        )
    return changes
