# SPDX-License-Identifier: GPL-3.0-only
"""Resolve edited soil fans in the compiler, not in the renderer.

The imported ground has long edges cut by several neighbouring faces.
An interior vertex may only become a complete fan *after* stitching those
neighbours. Reconstruct that topology before deciding what can follow the
active heightfield. Retain the original page/fragment/parent at every step.
"""

from collections import defaultdict

import numpy as np
from game_relief import SOIL, field


def footprint(p):
    mm = np.rint(p[..., ::2] * 1000).astype(np.int64)
    return (mm[..., 0] << 32) + (mm[..., 1] + 2000000)


def locked_sites(capture, f, candidates):
    # 2m cell masks are conservative. Do not move water, a carved doorway,
    # a deck or a piece of paving merely because there is soil beneath it.
    cells = np.memmap(capture / "grid.f32", mode="r", dtype="<f4").reshape(f["rows"] - 1, f["cols"] - 1, 5)
    wet = np.unpackbits(
        np.fromfile(capture / "water.u8", "u1"), bitorder="little", count=f["rows"] * f["cols"]
    ).reshape(f["rows"], f["cols"])
    out = set()
    for key, (x, _, z) in candidates.items():
        c = int((x - f["x"]) / f["cell"])
        r = int((z - f["z"]) / f["cell"])
        if not (0 <= c < f["cols"] - 1 and 0 <= r < f["rows"] - 1):
            out.add(key)
            continue
        bed, road, water, _, ground = cells[r, c]
        if ground < 0.5 or water > 0.5 or abs(road - bed) > 0.035 or wet[r : r + 2, c : c + 2].any():
            out.add(key)
    return out


def protect_hardscape(v, blocks, frames, candidates):
    # A contour that crosses an authored platform may share no vertex with
    # that platform. Check the local envelope including vertical walls.
    from scipy.spatial import cKDTree

    if not candidates:
        return set()
    keys = list(candidates)
    data = np.array(list(candidates.values()))
    search = cKDTree(data[:, ::2])
    out = set()
    first = 0
    for frame, block in zip(frames, blocks, strict=True):
        s = first
        first += block[-1]
        if block[2] != 0:
            continue
        _, x, _, z, q, *_ = frame
        ids = search.query_ball_point([x, z], q * 32768 + 0.2, p=np.inf)
        if not ids:
            continue
        section = v[s:first]
        pos = section["p"][~np.isin(section["ink"][:, 3], (*SOIL, 9))]
        if not len(pos):
            continue
        low, high = pos.min(1), pos.max(1)
        pad = np.array([0.14, 0.95, 0.14])
        for i in ids:
            if ((low <= data[i] + pad).all(1) & (high >= data[i] - pad).all(1)).any():
                out.add(keys[i])
    return out


def closed_corners(points, active, ground, rooted=None):
    """Each old edge must have one reverse edge and one common height.
    Reject double fans, folded corners, open cuts and layered planters.
    """
    selected = points[active]
    bad = abs(selected[:, :, 1] - ground(selected)) > 0.055
    if not bad.any():
        return {}
    keys = footprint(points)
    wanted = np.unique(keys[active][bad])
    entries = defaultdict(list)
    for i, j in np.argwhere(np.isin(keys, wanted)):
        entries[keys[i, j]].append((i, j))
    edits = {}
    for key, hits in entries.items():
        if not 3 <= len(hits) <= 32:
            continue
        a, b, c = np.stack([np.roll(points[i], -j, axis=0) for i, j in hits]).transpose(1, 0, 2)
        if np.ptp(a[:, 1]) > 0.0021:
            continue
        forward = footprint(b)
        links = dict(zip(forward, footprint(c), strict=True))
        if len(links) != len(hits) or set(links) != set(links.values()):
            continue
        # Reject a ring whose outer edges jump between different levels.
        ends = dict(zip(footprint(c), c[:, 1], strict=True))
        if any(abs(ends[key] - y) > 0.0021 for key, y in zip(forward, b[:, 1], strict=True)):
            continue
        cursor = forward[0]
        remaining = set(links)
        while cursor in remaining:
            remaining.remove(cursor)
            cursor = links[cursor]
        if remaining:
            continue
        e1, e2 = b - a, c - a
        area = np.cross(e1, e2)[:, 1]
        spans = np.linalg.norm(e1[:, ::2], axis=1)
        if area.min() <= 0.001 or spans.min() < 0.08 or spans.max() > 16:
            continue
        if abs(np.arctan2(area, np.sum(e1[:, ::2] * e2[:, ::2], axis=1)).sum() - 2 * np.pi) > 0.0001:
            continue
        level = np.floor(float(ground(a[:1])[0]) * 500 + 0.5) * 0.002
        local = rooted is not None and any(rooted[i] for i, j in hits)
        if local:
            # Limit any single pass to the root search envelope even if
            # the old, long bank triangle drops farther than that.
            if abs(level - a[0, 1]) > 3:
                continue
            level = np.round((a[0, 1] + np.clip(level - a[0, 1], -1.95, 1.95)) * 500) * 0.002
        elif abs(level - a[0, 1]) > 0.8:
            continue
        if not local and np.max(abs(b[:, 1] - level) / spans) > 0.75:
            continue
        edits[key] = (hits, level)
    return edits


def constrain_bank(a, moves, selected, blocked, expected):
    """A locked quay may stop the last free corner short of the target.
    Limit the displacement along each edge, not the entire linked slope.
    Each pass moves a proposal towards its original height on the 2 mm
    lattice. A cycle has a feasible solution at the unedited positions.
    """
    adjusted = set()
    limits = {}
    for key in sorted(selected):
        hits, level = moves[key]
        edges = []
        for i, j in hits:
            p = a[i, j]
            q = a[i, (j + 1) % 3]
            span = np.linalg.norm(q[::2] - p[::2])
            # Do not introduce a steeper step than either the original
            # edge or the visible bank's physical support allows.
            h0, h1 = expected(np.array([p, q]))
            limit = max(0.75 * span, abs(q[1] - p[1]) + 0.045, abs(h1 - h0) + 0.01)
            edges.append((footprint(q), q[1], limit))
        limits[key] = (a[hits[0]][1], edges)
    for _ in range(len(selected) + 2):
        changed = False
        for key, (old, edges) in limits.items():
            hits, current = moves[key]
            level = current
            for tag, start, limit in edges:
                y = start if tag in blocked or tag not in moves else moves[tag][1]
                if level > old and level > y + limit:
                    level = max(old, np.floor((y + limit) * 500) * 0.002)
                elif level < old and level < y - limit:
                    level = min(old, np.ceil((y - limit) * 500) * 0.002)
            if abs(level - current) > 0.0001:
                moves[key] = (hits, level)
                adjusted.add(key)
                changed = True
        if not changed:
            break
    for key, (_, edges) in limits.items():
        for tag, start, limit in edges:
            y = start if tag in blocked or tag not in moves else moves[tag][1]
            if abs(y - moves[key][1]) > limit + 0.0021:
                raise ValueError("planting slope conflicts with a protected neighbour")
    return adjusted


class SoilPatch:
    def __init__(self, select, claimed, changed, repairs, v, chunks, frames, ordinal):
        self.v, self.chunks, self.frames, self.ordinal, self.repairs = v, chunks, frames, ordinal, repairs
        # Keep explicitly surveyed verges, their contacts, paving, and
        # retired lawns out of this operation.
        rev = {(chunks[k], ordinal[k]): k for k in changed}
        children = []
        direct = select[~np.isin(select, list(changed))]
        self.existing = {}
        self.spans = {}
        for block, rows in repairs.items():
            _, x, y, z, q, *_ = frames[block]
            for edit in rows:
                k = rev[block, edit[0]]
                if k in claimed or len(edit) > 3 or not edit[2]:
                    continue
                triangles = np.reshape(edit[2], (-1, 3, 3)) * q + [x, y, z]
                start = len(direct) + len(children)
                self.spans[k] = range(start, start + len(triangles))
                self.existing[k] = edit
                children.extend((k, t) for t in triangles)
        self.raw = np.concatenate([direct, np.asarray([k for k, _ in children], dtype=int)])
        self.points = np.concatenate(
            [v["p"][direct].astype(float), np.array([q for _, q in children], dtype=float).reshape(-1, 3, 3)]
        )
        self.is_edit = np.arange(len(self.raw)) >= len(direct)
        self.touched = set()

    def settle(self, capture, blocks, frame, delta, expected, replaced, joined=None):
        a = self.points
        delta_y = field(delta, a[:, :, 0], a[:, :, 2], frame)
        center = a.mean(1)
        active = (np.max(abs(delta_y), axis=1) > 1e-5) | (
            abs(field(delta, center[:, 0], center[:, 2], frame)) > 1e-5
        )
        # The old folds have already been removed. All their newly drawn
        # faces must follow the active grade, even where the height delta
        # at the three rim points happens to be zero.
        active |= np.isin(self.raw, list(replaced))
        from planting_verges import witnesses

        focus, records = witnesses(self, blocks, frame, capture, expected)
        if joined is not None:
            focus |= joined
        active |= focus
        moves = closed_corners(a, active, expected, focus)
        candidates = {key: a[hits[0]] for key, (hits, _) in moves.items()}
        blocked = locked_sites(capture, frame, candidates)
        blocked.update(protect_hardscape(self.v, blocks, self.frames, candidates))
        targets = {
            k: np.array([p[0], moves[k][1], p[2]])
            for k, p in candidates.items()
            if any(focus[i] for i, _ in moves[k][0])
        }
        blocked.update(protect_hardscape(self.v, blocks, self.frames, targets))
        fitted = constrain_bank(a, moves, targets.keys() - blocked, blocked, expected)
        for key, (hits, level) in moves.items():
            if key in blocked:
                continue
            for i, j in hits:
                a[i, j, 1] = level
                active[i] = True
                self.is_edit[i] = True
                self.touched.add(i)
        # Keep an additional ring for a paired edge exactly at the border
        # of a protected or unchanged area. Its corners remain fixed.
        keys = footprint(a)
        slots = np.flatnonzero(np.isin(keys, np.unique(keys[active])).any(1))
        return (
            slots,
            active[slots],
            focus[slots],
            {
                "interiors": len(moves) - len(blocked),
                "protected": len(blocked),
                "rooted": len(targets.keys() - blocked),
                "bounded": len(fitted),
                "planting": records,
            },
        )

    def local(self, k, points):
        _, x, y, z, q, *_ = self.frames[self.chunks[k]]
        coords = np.rint((points - [x, y, z]) / q).astype(np.int64)
        if np.max(abs(coords)) > 32767 or np.max(abs(coords * q + [x, y, z] - points)) > 0.00011:
            raise ValueError("soil points do not belong to this fragment")
        return coords

    def emit(self, slots, refined):
        from stitch import odd

        local = {slots[i]: t for i, t in refined.items()}
        dirty = {self.raw[i]: i for i in sorted(self.touched | set(local))}
        for k, row in self.existing.items():
            if len(row[2]) % 18 == 0:
                dirty.setdefault(k, self.spans[k].start)
        for k, slot in dirty.items():
            patch = []
            for i in self.spans.get(k, [slot]):
                if i in local:
                    patch.extend(local[i])
                else:
                    patch.append(self.local(k, self.points[i]))
            if not odd(patch) or len(patch) > 127:
                raise ValueError(
                    f"invalid soil parent capacity at {self.chunks[k]}:{self.ordinal[k]} ({len(patch)})"
                )
            data = np.array(patch).ravel().tolist()
            if k in self.existing:
                self.existing[k][2] = data
            else:
                source = self.local(k, self.v["p"][k].astype(float))
                self.repairs[self.chunks[k]].append([int(self.ordinal[k]), source.ravel().tolist(), data])
