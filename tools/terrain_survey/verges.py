# SPDX-License-Identifier: GPL-3.0-only
"""Rebuild a torn strip inside a surveyed perimeter, without a second floor.

The ring identifies existing exterior edges, not replacement elevations.
All vertical coordinates are read from the final adjacent triangles. A change
of page, soil, incident edges, area or number of folds requires fresh review.
"""

from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely as sh
from scipy.optimize import linear_sum_assignment

from survey import read


def rebuild(triangles, ink, recipe, adjoining=()):
    """Input and output use integer millimetres in XYZ order."""
    boundary = np.rint(np.asarray(recipe["boundary"]) * 1000).astype(np.int64)
    area = sh.Polygon(boundary)
    if not area.is_valid or not 0 < area.area < 250e6:
        raise ValueError("bad verge perimeter")
    xz = triangles[:, :, ::2]
    faces = sh.polygons(xz)
    size = sh.area(faces)
    inside = sh.within(faces, area) & (size > 0)
    folds = (
        (size == 0)
        & sh.covered_by(sh.linestrings(xz), area)
        & (np.ptp(xz, axis=1).max(1) > 0)
    )
    selected = inside | folds
    if [int(inside.sum()), int(folds.sum())] != recipe["counts"]:
        raise ValueError("verge survey changed: " + str((inside.sum(), folds.sum())))
    if not np.all(ink[selected] == recipe["soil"]):
        raise ValueError("mixed verge materials")
    # Screen other triangles within this fragment. Never cut into a
    # different parcel, paving or overlapping surface to fill a missing edge.
    nearby = (xz.max(1) >= boundary.min(0)).all(1) & (xz.min(1) <= boundary.max(0)).all(
        1
    )
    if np.any(
        sh.area(sh.intersection(faces[nearby & ~selected & (size > 0)], area)) > 0.5
    ):
        raise ValueError("another face crosses the surveyed verge")
    neighbors = triangles[nearby & ~selected & (size > 0)]
    if len(adjoining):
        if np.any(
            sh.area(sh.intersection(sh.polygons(adjoining[:, :, ::2]), area)) > 0.5
        ):
            raise ValueError("a neighboring fragment crosses the surveyed verge")
        neighbors = np.concatenate([neighbors, adjoining])
    result = close_ring(boundary, neighbors)
    fresh = sh.polygons(result[:, :, ::2])
    return match_verge(recipe, boundary, faces, size, inside, selected, result, fresh)


def close_ring(boundary, neighbors, tolerance=0):
    """Triangulate only where each rim edge is present exactly once."""
    area = sh.Polygon(boundary)
    if not area.is_valid or not 0 < area.area < 250e6:
        raise ValueError("invalid weld perimeter")
    support = defaultdict(list)
    for t in neighbors:
        for a, b in zip(t, np.roll(t, -1, axis=0)):
            support[tuple(sorted((tuple(a[::2]), tuple(b[::2]))))].append((a, b))
    points = {}

    def edges(ring):
        for a, b in zip(ring, np.roll(ring, -1, axis=0)):
            yield tuple(sorted((tuple(a), tuple(b))))

    for key in edges(boundary):
        if len(support[key]) != 1:
            raise ValueError("ambiguous exterior edge " + str(key))
        for p in support[key][0]:
            if np.max(abs(points.setdefault(tuple(p[::2]), p) - p)) > tolerance:
                raise ValueError("disconnected exterior grades")
    result = []
    counts = Counter()
    for part in sh.get_parts(sh.constrained_delaunay_triangles(area)):
        a = np.stack([points[tuple(t)] for t in sh.get_coordinates(part)[:3]])
        if np.cross(a[1] - a[0], a[2] - a[0])[1] < 0:
            a = a[[0, 2, 1]]
        result.append(a)
        counts.update(edges(a[:, ::2]))
    boundary_keys = set(edges(boundary))
    if any(counts[k] != 1 for k in boundary_keys) or any(
        counts[k] != 2 for k in counts.keys() - boundary_keys
    ):
        raise ValueError("new verge is not watertight")
    result = np.stack(result)
    fresh = sh.polygons(result[:, :, ::2])
    filled = sh.unary_union(fresh)
    if not sh.equals(area, filled) or sh.area(fresh).sum() != area.area:
        raise ValueError("verge coverage or overlap")
    return result


def match_verge(recipe, boundary, faces, size, inside, selected, result, fresh):
    area = sh.Polygon(boundary)
    # Choose the strongest overlapping original triangle for each new one.
    # This preserves source ownership and avoids creating a new pick target.
    old = np.flatnonzero(inside)
    score = sh.area(sh.intersection(fresh[:, None], faces[old][None, :]))
    i, j = linear_sum_assignment(score, maximize=True)
    if len(i) != len(result) or (score[i, j] <= 0).any():
        raise ValueError("untraceable verge triangle")
    replacements = {k: [] for k in np.flatnonzero(selected)}
    for a, b in zip(i, j, strict=True):
        replacements[old[b]] = result[a]
    before = sh.unary_union(faces[old])
    return replacements, {
        "name": recipe["name"],
        "page": recipe["page"],
        "chunk": recipe["chunk"],
        "before": len(replacements),
        "after": len(result),
        "perimeter": len(boundary),
        "area": area.area / 1e6,
        "opened": round((area.area - before.area) / 1e6, 6),
        "overlap": round((size[inside].sum() - before.area) / 1e6, 6),
    }


def plan(v, blocks, frames, ordinal):
    edits = defaultdict(list)
    claimed = set()
    rigid = set()
    records = []
    contacts = []
    end = np.cumsum([row[-1] for row in blocks])
    for desc in read(Path(__file__).with_name("verges.json")):
        if "fragments" in desc:
            record = mend_across_pages(
                desc, blocks, frames, v, end, ordinal, claimed, edits
            )
            records.append(record)
            continue
        matches = [
            k
            for k, q in enumerate(blocks)
            if q[:4] == [desc["page"], desc["chunk"], 0, desc["first"]]
        ]
        if len(matches) != 1:
            raise ValueError("re-survey missing verge " + desc["name"])
        k = matches[0]
        _, x, y, z, q, _, indexed = frames[k]
        if indexed or abs(q - 0.001) > 1e-10:
            raise ValueError("verge requires original millimetre grid")
        origin = np.rint(np.asarray([x, y, z]) * 1000).astype(np.int64)
        start = end[k] - blocks[k][-1]
        items = v[start : end[k]]
        tri = np.rint(items["p"].astype(float) * 1000).astype(np.int64)
        # A boundary may lie on a chunk or streaming-page cut. An external
        # vertex is admissible only if its entire edge still exists today.
        boundary = np.asarray(desc["boundary"])
        lo, hi = boundary.min(0) - 0.002, boundary.max(0) + 0.002
        nearby = []
        for j, (_, u, _, w, scale, *_) in enumerate(frames):
            if j == k or blocks[j][2] != 0:
                continue
            span = scale * 32768
            if (
                u + span < lo[0]
                or u - span > hi[0]
                or w + span < lo[1]
                or w - span > hi[1]
            ):
                continue
            rows = v[end[j] - blocks[j][-1] : end[j]]
            pts = rows["p"][:, :, ::2]
            inside = (
                (pts.max(1) >= lo).all(1)
                & (pts.min(1) <= hi).all(1)
                & np.isin(rows["ink"][:, 3], (4, 7, 8))
            )
            if inside.any():
                nearby.extend(rows["p"][inside])
        adjoining = np.rint(np.asarray(nearby, dtype=float) * 1000).astype(np.int64)
        plans, receipt = rebuild(tri, items["ink"], desc, adjoining)
        for n, t in plans.items():
            if start + n in claimed:
                raise ValueError("overlapping verge recipes")
            claimed.add(start + n)
            rigid.add(start + n)
            edits[k].append(
                [
                    int(ordinal[start + n]),
                    (tri[n] - origin).ravel().tolist(),
                    (t - origin).ravel().tolist() if len(t) else [],
                ]
            )
        stone = tri[np.isin(items["face"], desc["slabs"])]
        whole = items[np.isin(items["face"], desc["slabs"])]
        if len(stone) != len(desc["slabs"]) or np.any(whole["ink"][:, 3] != 0):
            raise ValueError("apron sources changed")
        soil = np.stack(
            [
                t
                for t in plans.values()
                if len(t) and t[:, 2].min() >= desc["startZ"] * 1000
            ]
        )
        contacts.append((desc["page"], desc["chunk"], soil, stone))
        receipt.update(slabs=len(stone), supports=len(soil))
        records.append(receipt)
    return edits, claimed, records, contacts, rigid


def contact_bytes(header, records):
    """Same winding as the rendered soil. Keep slab finish and grass separate."""
    out = bytearray()
    sources = []
    for page, chunk, soil, stone, *source in records:
        bank, apron = "relief-bank", "relief-apron"
        if source:
            if source != ["shore"]:
                raise ValueError("unknown verge source")
            bank, apron = "relief-shore", "relief-kerb"
        for kind, material, mesh in ((bank, "grass", soil), (apron, "stone", stone)):
            if not len(mesh):
                continue
            points = np.rint(mesh * 0.1).astype(np.int64)
            normals = np.cross(points[:, 1] - points[:, 0], points[:, 2] - points[:, 0])
            if np.any(normals[:, 1] <= 0):
                raise ValueError("folded contact")
            a = points.min(axis=(0, 1))
            b = points.max(axis=(0, 1))
            tx, tz = int(a[0] // 3200), int(a[2] // 3200)
            if b[0] > 3200 * (tx + 1) or b[2] > 3200 * (tz + 1):
                raise ValueError("split contact at tile edge")
            row = [
                tx,
                tz,
                kind,
                len(points),
                int(a[0] // 100),
                int(a[2] // 100),
                int(-(-b[0] // 100)),
                int(-(-b[2] // 100)),
            ]
            header["pages"].append(row)
            if kind not in header["supports"]:
                header["supports"].append(kind)
            header.setdefault("materials", {})[kind] = material
            sources.append([page, chunk, kind, len(points)])
            relative = points - [tx * 3200, 0, tz * 3200]
            if abs(relative).max() >= 32768:
                raise ValueError("contact overflow")
            data = relative.reshape(-1, 9).T.astype("<i2").copy().view("u1")
            out.extend(data.reshape(9, -1, 2).transpose(0, 2, 1).tobytes())
    if sources:
        header["relief"]["verges"] = sources
    return bytes(out)


def mend_across_pages(desc, blocks, frames, v, end, ordinal, claimed, edits):
    """Cut out a folded ribbon across several page frames. Outside the
    stitched area an old triangle may only retire if covered independently.
    Keep original fragments and per-face provenance for all replaced soil.
    """
    from stitch import odd, signed

    boundary = np.rint(np.array(desc["boundary"]) * 1000).astype(np.int64)
    perimeter = sh.Polygon(boundary)
    if not perimeter.is_valid or perimeter.area < 1:
        raise ValueError("invalid shared area")
    low, high = boundary.min(0) - 2, boundary.max(0) + 2
    incident, replace = [], {}
    paving = []
    anchors = desc.get("paving", [])
    refs = {
        (page, chunk, first): set(ids) for page, chunk, first, ids in desc["fragments"]
    }
    for k, (page, chunk, lod, first, _, n) in enumerate(blocks):
        if lod:
            continue
        _, x, _, z, q, _, indexed = frames[k]
        radius = 32768 * q
        if ((np.array([x, z]) + radius) * 1000 < low).any() or (
            (np.array([x, z]) - radius) * 1000 > high
        ).any():
            continue
        start = end[k] - n
        items = v[start : end[k]]
        for key, part, offset, face, colour in anchors:
            if (page, chunk, first) != (key, part, offset):
                continue
            hits = np.flatnonzero(items["face"] == face)
            if (
                len(hits) != 1
                or colour[3] != 0
                or not np.array_equal(items["ink"][hits[0]], colour)
            ):
                raise ValueError("verge needs the original paved edge")
            paving.append(int(start + hits[0]))
        owned = refs.get((page, chunk, first), set())
        if owned:
            if indexed or q > 0.002:
                raise ValueError("unsupported weld fragment")
            for face in sorted(owned):
                hits = np.flatnonzero(items["face"] == face)
                if len(hits) != 1 or not np.array_equal(
                    items["ink"][hits[0]], desc["soil"]
                ):
                    raise ValueError("changed weld source")
                replace[int(start + hits[0])] = k
        pos = items["p"][:, :, ::2]
        near = (
            (pos.min(1) * 1000 <= high).all(1)
            & (pos.max(1) * 1000 >= low).all(1)
            & np.isin(items["ink"][:, 3], (4, 7, 8))
        )
        incident.extend(start + np.flatnonzero(near))
    if len(replace) != sum(len(s) for s in refs.values()) or set(replace) & claimed:
        raise ValueError("missing or overlapping weld source")
    neighbors = sorted(set(incident) - replace.keys())

    def local(ids):
        return np.rint(v["p"][ids].astype(float) * 1000).astype(np.int64)

    old = local(list(replace))
    join = local(neighbors)
    if len(anchors) != len(paving):
        raise ValueError("missing paved edge")
    if paving:
        # A road shares the horizontal seam, with an authored 1–3 mm
        # material bias. Verify both ends. Leave the road itself untouched.
        rim = local(paving)
        for q in rim:
            shared = 0
            for p in q:
                if not np.any((boundary == p[::2]).all(1)):
                    continue
                heights = join[:, :, 1][(join[:, :, ::2] == p[::2]).all(2)]
                if not len(heights) or np.max(abs(heights - p[1])) > 3:
                    raise ValueError("paved edge and original soil grades diverge")
                p[1] = heights[0]
                shared += 1
            if shared != 2:
                raise ValueError("expected one exterior paving edge")
        join = np.concatenate([join, rim])
    old_faces = sh.polygons(old[:, :, ::2])
    original = sh.unary_union(old_faces)
    others = sh.unary_union(sh.polygons(join[:, :, ::2]))
    if (
        sh.area(others & perimeter) > 0.5
        or sh.area(original - perimeter - others) > 0.5
    ):
        raise ValueError("shared weld would overwrite soil or uncover a hole")
    result = close_ring(boundary, join, 1)
    new_faces = sh.polygons(result[:, :, ::2])
    score = sh.area(sh.intersection(new_faces[:, None], old_faces[None, :]))
    # Quantize to the source page. A page using 2mm units may only own
    # triangles that fit both the position range and its boundary lattice.
    output = defaultdict(list)
    for i, t in enumerate(result):
        for j in np.argsort(-score[i], kind="stable"):
            raw = list(replace)[j]
            _, x, y, z, q, _, _ = frames[replace[raw]]
            if score[i, j] <= 0:
                break
            local_t = np.rint((t * 0.001 - [x, y, z]) / q).astype(np.int64)
            if np.max(abs(local_t)) > 32767 or signed(local_t) <= 0:
                continue
            if np.max(abs((local_t * q + [x, y, z]) * 1000 - t)) > 1.001:
                continue
            output[raw].append(local_t)
            break
        else:
            raise ValueError("weld outside fragment")
        if sum(map(len, output.values())) != i + 1:
            raise ValueError("weld has no source triangle")
    for raw, k in replace.items():
        _, x, y, z, q, _, _ = frames[k]
        source = np.rint((v["p"][raw].astype(float) - [x, y, z]) / q).astype(np.int64)
        triangles = output[raw]
        if triangles and not odd(list(triangles)):
            raise ValueError("weld parent cannot be represented")
        patches = np.asarray(triangles, dtype=np.int64).ravel().tolist()
        edits[k].append([int(ordinal[raw]), source.ravel().tolist(), patches])
        claimed.add(raw)
    return {
        "name": desc["name"],
        "fragments": len(refs),
        "before": len(replace),
        "after": sum(map(len, output.values())),
        "perimeter": len(boundary),
        "area": perimeter.area / 1e6,
        "opened": round((perimeter - original).area / 1e6, 6),
        "overlap": round(
            (sh.area(old_faces).sum() - (original & perimeter).area) / 1e6, 6
        ),
    }
