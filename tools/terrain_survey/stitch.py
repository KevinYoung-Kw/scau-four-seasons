# SPDX-License-Identifier: GPL-3.0-only
"""Conform a long earth edge to its single, oppositely-wound neighbour chain.

All heights come from existing cut vertices. Never enable general proximity
welding: floors, shore lines, walls and intentional voids remain independent.
The second pass retires only fully superseded ornamental lawns and requires
proof of a detailed floor under each one, including existing paths.
"""

from collections import Counter, defaultdict

import numpy as np
import shapely as sh


def boundary_keys(mm, quanta):
    """Canonicalise only the key of an unambiguous 1/2 mm page join.

    A shared original XYZ can round to an odd height on a fine page and
    an adjacent even height on a coarse page. Never collapse different
    heights within one precision class. Use the coarse value for the key
    and restore each source corner in the emitted contour.
    """
    if quanta is None:
        return mm
    raw = mm.reshape((-1, 3))
    steps = np.repeat(np.asarray(quanta), 3)
    if len(steps) != len(raw):
        raise ValueError("wrong precision count")
    xz = (raw[:, 0] << 32) + (raw[:, 2] + 2000000)
    # Min/max over the whole stack rejects a second level or ambiguous ties.
    _, gid = np.unique(xz, return_inverse=True)
    groups = gid.max(initial=-1) + 1
    small = np.full(groups, 130000, np.int64)
    large = -small.copy()
    np.minimum.at(small, gid, raw[:, 1])
    np.maximum.at(large, gid, raw[:, 1])
    same = large - small == 1
    fine = np.isclose(steps, 0.001, rtol=0, atol=1e-8)
    coarse = np.isclose(steps, 0.002, rtol=0, atol=1e-8)
    odd = raw[:, 1] % 2 != 0
    ok = same.copy()
    ok[gid[~((fine & odd) | (coarse & ~odd))]] = False
    normalized = raw.copy()
    pick = ok[gid] & fine
    normalized[pick, 1] = np.where(small[gid[pick]] % 2, large[gid[pick]], small[gid[pick]])
    return normalized.reshape(mm.shape)


def boundaries(triangles, quanta=None):
    # Millimetres in the signed campus frame, independent of page origins.
    mm = np.rint(triangles * 1000).astype(np.int64)
    if np.max(abs(mm[:, :, [0, 2]])) >= 2000000 or np.max(abs(mm[:, :, 1])) >= 125000:
        raise ValueError("earth outside seam key range")
    mm = boundary_keys(mm, quanta)
    packed = (mm[:, :, 0] << 40) + ((mm[:, :, 2] + 2000000) << 18) + (mm[:, :, 1] + 130000)
    _, order, ix = np.unique(packed, return_index=True, return_inverse=True)
    points = mm.reshape(-1, 3)[order]
    a = ix.reshape((-1, 3))
    b = np.roll(a, -1, axis=1)
    merged = (np.minimum(a, b) << 32) | np.maximum(a, b)
    _, source, count = np.unique(merged, return_index=True, return_counts=True)
    return a, points, source[count == 1]


def chains(faces, points, exposed):
    start = faces[exposed // 3, exposed % 3]
    end = faces[exposed // 3, (exposed + 1) % 3]
    link = defaultdict(list)
    for u, v, k in zip(start, end, exposed):
        link[int(u)].append((int(v), int(k)))
    d = points[end] - points[start]
    coords = points.tolist()
    choices = {}
    for edge, j, k, length in zip(exposed, start, end, np.hypot(d[:, 0], d[:, 2])):
        if length < 450 or length > 78000:
            continue
        # Seek a unique monotone chain from the other end. The original
        # Blender XZ lattice is decimetric. Never round the heights to it.
        ax, ay, az = coords[k]
        bx, by, bz = coords[j]
        dx, dz, dh = (bx - ax) / length, (bz - az) / length, (by - ay) / length
        todo = [(int(k), 0, [])]
        found = []
        visits = 0
        while todo and len(found) < 2 and visits < 65:
            at, last, path = todo.pop()
            visits += 1
            for cur, side in link.get(at, ()):
                if cur == j:
                    if path:
                        found.append(path + [(cur, side, 0.0, 0.0)])
                    continue
                x, y, z = coords[cur]
                x -= ax
                z -= az
                y -= ay
                q = x * dx + z * dz
                if q - last < 44 or q > length - 44 or abs(x * dz - z * dx) > 110 or abs(y - q * dh) > 1800:
                    continue
                todo.append((cur, q, path + [(cur, side, abs(x * dz - z * dx), abs(y - q * dh))]))
        if len(found) == 1 and visits < 65:
            choices[int(edge)] = found[0]
    return choices


def signed(t):
    return np.cross(t[1] - t[0], t[2] - t[0])[1]


def odd(triangles):
    # WSP stores a single parent per *pair* of new faces. Split on a
    # representable point of the longest straight edge without bending it.
    if len(triangles) % 2:
        return True
    options = []
    for i, t in enumerate(triangles):
        for k in range(3):
            diff = t[k] - t[(k + 1) % 3]
            n = np.gcd.reduce(abs(diff))
            if n > 1:
                options.append((int(np.dot(diff, diff)), i, k, n))
    if not options:
        return False
    _, i, k, n = max(options)
    a, b, c = np.roll(triangles[i], -k, axis=0)
    mid = a + (b - a) // n * (n // 2)
    triangles[i] = np.stack((a, mid, c))
    triangles.append(np.stack((mid, b, c)))
    return True


def retessellate(ring, origin, step, source):
    local = np.rint((ring - origin) / step).astype("i8")
    if np.max(abs(local)) >= 32767 or np.max(abs(local * step + origin - ring)) > 0.0011:
        return None, "precision"
    lookup = {tuple(t[::2]): t for t in local}
    polygon = sh.Polygon(local[:, ::2])
    if len(lookup) != len(local) or not polygon.is_valid or polygon.area <= 0:
        return None, "fold"
    if abs(polygon.area * 2 / signed(source) - 1) > 0.38:
        return None, "ambiguous"
    triangles = []
    for part in sh.get_parts(sh.constrained_delaunay_triangles(polygon)):
        tri = np.stack([lookup[tuple(x)] for x in sh.get_coordinates(part)[:3]])
        if signed(tri) < 0:
            tri = tri[[0, 2, 1]]
        triangles.append(tri)
    # Check representability now, but insert the parent-pair split only
    # after all neighbours have been fitted. A temporary split would make
    # a complete fan appear to have an open edge.
    if len(triangles) != len(ring) - 2 or len(triangles) > 63 or not odd(list(triangles)):
        return None, "unrepresentable"
    if any(signed(t) <= 0 for t in triangles):
        return None, "degenerate"
    return np.stack(triangles).ravel().tolist(), None


def place(record, ix, original, fine):
    record.append([int(ix), original.ravel().tolist(), fine])


def lawns(v, ids, chunks, blocks):
    """Find superseded flat placeholder lawns. Require an independent cover
    by ground or paving, not roof silhouettes, tree crowns or a water sheet.
    """
    color = v["ink"][ids]
    index = ids[np.all(color == [148, 173, 96, 4], axis=1)]
    if not len(index):
        return [], [], {}
    p = v["p"][index]
    large = np.ptp(p, axis=1).max(1) > 20
    refs = {(int(chunks[i]), int(v["face"][i])) for i in index[large]}
    used = [i for i in index if (int(chunks[i]), int(v["face"][i])) in refs]
    if not used:
        return [], [], {}
    # Keep independently verified clusters, even when an unrelated garden
    # has no replacement yet.
    merged = sh.union_all(sh.polygons(v["p"][used][:, :, [0, 2]].astype(float)), grid_size=0.01)
    roofless = np.array([b[2] == 0 for b in blocks])[chunks]
    coords = v["p"]
    close = np.zeros(len(v), bool)
    lo, bot, hi, top = merged.bounds
    for k in range(0, len(v), 250000):
        xyz = coords[k : k + 250000]
        close[k : k + len(xyz)] = (
            (xyz[:, :, 0].max(1) >= lo)
            & (xyz[:, :, 2].max(1) >= bot)
            & (xyz[:, :, 0].min(1) <= hi)
            & (xyz[:, :, 2].min(1) <= top)
        )
    surrounding = np.flatnonzero(roofless & close)
    palette = {
        (153, 183, 97, 4),
        (121, 123, 119, 5),
        (116, 119, 117, 5),
        (119, 119, 115, 5),
        (114, 117, 117, 5),
        (170, 148, 122, 0),
        (207, 191, 172, 0),
        (174, 170, 153, 0),
        (181, 173, 153, 0),
    }
    near = np.array([i for i in surrounding if tuple(v["ink"][i]) in palette], dtype=int)
    if not len(near):
        return [], [], {}
    adj = coords[near].astype(float).round(3)
    normal = np.cross(adj[:, 1] - adj[:, 0], adj[:, 2] - adj[:, 0])
    fine = (np.ptp(adj, axis=1).max(1) < 15) & (np.ptp(adj[:, :, 1], axis=1) < 2) & (normal[:, 1] > 1e-5)
    adj = adj[fine]
    polygons = sh.polygons(adj[:, :, [0, 2]])
    # A verified L1 paving bed may be the only coverage of a narrow
    # strip in the coarse page. Retain its clipped silhouette in that page,
    # one paving-course thickness below L1 to avoid coplanar fragments.
    medium = np.array([r[2] == 1 for r in blocks])[chunks]
    pavers = np.flatnonzero(medium & close & np.all(v["ink"] == [181, 173, 153, 0], axis=1))
    beds = coords[pavers].astype(float).round(4)
    bedshape = sh.polygons(beds[:, :, [0, 2]])
    result = []
    stats = []
    support = {}
    for region in sh.get_parts(merged):
        if (
            not region.is_valid
            or not 2000 <= region.area <= 3300
            or abs(region.area - region.envelope.area) > 0.02
        ):
            continue
        group = [i for i in used if region.covers(sh.Point(v["p"][i].mean(0)[::2]))]
        if not group:
            continue
        floor = coords[group][:, :, 1]
        pick = (
            (adj[:, :, 1].min(1) > floor.min() - 2)
            & (adj[:, :, 1].max(1) < floor.max() + 2)
            & sh.intersects(polygons, region)
        )
        coverage = sh.union_all(polygons[pick], grid_size=0.001)
        missing = region - coverage
        proof = missing
        refs = []
        if missing.area > 0.015 and missing.area < region.area * 0.01:
            hits = np.flatnonzero(
                sh.intersects(bedshape, missing)
                & (beds[:, :, 1].max(1) < floor.max() + 1)
                & (beds[:, :, 1].min(1) > floor.min() - 1)
            )
            bottom = sh.union_all(bedshape[hits], grid_size=0.001)
            proof = missing - bottom
            apron = []
            for j in hits:
                if bedshape[j].area < 1.0e-6:
                    continue
                cut = sh.intersection(bedshape[j], region)
                points = beds[j]
                verts = points[:, [0, 2]]
                slope = np.linalg.solve(np.c_[verts, np.ones(3)], points[:, 1])
                for t in sh.get_parts(sh.constrained_delaunay_triangles(cut)):
                    if t.area < 0.0003:
                        continue
                    pts = sh.get_coordinates(t)[:3]
                    y = np.c_[pts, np.ones(3)] @ slope - 0.04
                    tri = np.stack([pts[:, 0], y, pts[:, 1]], axis=1)
                    apron.append(tri if signed(tri) > 0 else tri[[0, 2, 1]])
                addr = pavers[j]
                refs.append([*blocks[chunks[addr]][:2], int(v["face"][addr])])
            if not apron or len(apron) > 110:
                continue
            support[group[0]] = apron
        if proof.area > 0.015 or not proof.buffer(-0.003).is_empty:
            continue
        result.extend(group)
        stats.append(
            {
                "bounds": region.bounds,
                "area": region.area,
                "uncovered": round(proof.area, 6),
                "faces": int(pick.sum()),
                "retired": len(group),
                "reused": refs,
                "coarseGap": round(missing.area, 5),
            }
        )
    return result, stats, support


def conform(v, ids, chunks, blocks, frames, ordinal):
    xyz = v["p"][ids]
    active = np.cross(xyz[:, 1] - xyz[:, 0], xyz[:, 2] - xyz[:, 0])[:, 1] > 0.001
    up = ids[active]
    faces, points, exposed = boundaries(xyz[active].astype(float), np.array([f[4] for f in frames])[chunks[up]])
    chosen = chains(faces, points, exposed)
    owners = Counter(side for path in chosen.values() for _, side, _, _ in path)
    groups = defaultdict(list)
    skipped = Counter()
    retire, coverage, support = lawns(v, ids, chunks, blocks)
    changed = set()
    stats = []
    for tri in sorted({edge // 3 for edge in chosen}):
        k = up[tri]
        if k in retire:
            continue
        page = chunks[k]
        _, x, y, z, step, _, indexed = frames[page]
        if indexed or step > 0.002:
            skipped["mask"] += 1
            continue
        origin = np.array([x, y, z])
        contour = []
        links = []
        for j, a in enumerate(faces[tri]):
            path = chosen.get(tri * 3 + j)
            contour.append(np.rint(v["p"][k, j].astype(float) * 1000).astype(int))
            if not path:
                continue
            if any(
                side in chosen
                or owners[side] != 1
                or edge_face == tri
                or v["ink"][up[edge_face], 3] != v["ink"][k, 3]
                for _, side, _, _ in path
                for edge_face in [side // 3]
            ):
                continue
            contour.extend(points[u] for u, _, _, _ in reversed(path[:-1]))
            links.append(path)
        if not links:
            skipped["shared"] += 1
            continue
        src = np.rint((v["p"][k].astype(float) - origin) / step).astype("i8")
        matches, reason = retessellate(np.array(contour) * 0.001, origin, step, src)
        if reason:
            skipped[reason] += 1
            continue
        place(groups[page], ordinal[k], src, matches)
        changed.add(k)
        stats.append(
            [int(page), int(v["face"][k]), len(links), round(max(t[-1] for path in links for t in path), 2)]
        )
    for k in retire:
        page = chunks[k]
        _, x, y, z, step, _, _ = frames[page]
        src = np.rint((v["p"][k].astype(float) - [x, y, z]) / step).astype("i8")
        if k in support:
            triangles = []
            for tri in support[k]:
                raw = np.rint((tri - [x, y, z]) / step).astype("i8")
                if signed(raw) > 0:
                    triangles.append(raw)
            if not triangles or not odd(triangles) or abs(np.stack(triangles)).max() >= 32767:
                raise ValueError("paving fallback cannot fit original fragment")
            groups[page].append(
                [int(ordinal[k]), src.ravel().tolist(), np.stack(triangles).ravel().tolist(), True]
            )
        else:
            place(groups[page], ordinal[k], src, [])
        changed.add(k)
    report = {
        "candidates": len(chosen),
        "faces": len(stats),
        "conformed": sum(r[2] for r in stats),
        "rejected": dict(skipped),
        "lawns": coverage,
        "retired": len(retire),
    }
    return groups, changed, report, stats
