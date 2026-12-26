# SPDX-License-Identifier: GPL-3.0-only
"""Regrade six existing courts. All authored heights come from their WSP.

The ground is the same 2 m collision grid with signed 0.5 m refinements.
The positions in course_beds.json are measured corners (millimetres) of the
painted field, grouped by consecutive OSM way ids, not the new north parcel.
The slope west of way 865195433 must meet the bed without cutting the ridge.
"""

from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely as sh
from claims import reservations
from game_relief import FACES, SOIL, field
from grade_surface import Grade
from survey import read

SOURCE = Path(__file__).with_suffix(".json")
COURT = (50, 108, 97, 0)
# Page key, chunk, first ordinal and count. The six old courts are below
# the high-detail parcel. A replacement page needs its own signed survey.
BASKET = {
    ("f0ed81f4163ca231", 14): (448, 16),
    ("1788d937ae56a7fd", 2): (192, 80),
    ("1788d937ae56a7fd", 7): (619, 192),
}
TENNIS = {("ec4a37262530d077", 10), ("ec4a37262530d077", 13)}
PAGES = TENNIS | set(BASKET)


def _sites(folder):
    ref, meta = read(SOURCE), read(folder / "capture.json")
    if any(ref[k] != meta[k] for k in ("geometry", "contact")) or not meta.get("authoringWorld"):
        raise ValueError("Resurvey the old sports grounds")
    return [(s["cm"], [sh.Polygon(np.asarray(p) * 0.001) for p in s["pitches"]]) for s in ref["areas"]]


def _ground(folder, frame):
    return np.fromfile(folder / "survey.i16", "<i2").reshape(frame["rows"], frame["cols"])


def course_grades(folder, frame, grid):
    """Return ordered before/after cm triples; never amend a parent array."""
    if tuple(frame[k] for k in ("x", "z", "cols", "rows", "cell")) != (-1600, -1152, 1601, 993, 2):
        raise ValueError("Unexpected field frame")
    original = _ground(folder, frame)
    model = Grade(folder, frame, original)
    graded = grid.copy()
    fine = []
    width = (frame["cols"] - 1) * 4 + 1
    for cm, pitches in _sites(folder):
        area = sh.union_all(pitches)
        left, top, right, bottom = area.bounds

        def axis(a, b):
            return np.arange(np.floor(a / 2 - 3) * 2, np.ceil(b / 2 + 3) * 2 + 0.1, 0.5)

        x, z = np.meshgrid(axis(left, right), axis(top, bottom))
        dist = sh.distance(area, sh.points(x, z))
        i, j = ((x - frame["x"]) * 2).astype(int), ((z - frame["z"]) * 2).astype(int)
        vertices = (i % 4 == 0) & (j % 4 == 0)
        rows, cols = j[vertices] // 4, i[vertices] // 4
        if np.any(model.offset(x, z)) or np.any(graded[rows, cols] != original[rows, cols]):
            raise ValueError("Overlapping claim on an old court")
        reserved = np.zeros(x.shape, bool)
        for claim in reservations():
            a, b, c, d = claim["bounds"]
            reserved |= (x >= a - 2) & (x <= c + 2) & (z >= b - 2) & (z <= d + 2)
        # The longest edge of a high resolution triangle measures sqrt(.5).
        # Hold the bed through that last shared vertex, then meet the lawn.
        blend = np.clip((1.57 - dist) / (1.57 - 0.708), 0, 1)
        current = field(original, x, z, frame)
        target = current + (cm - current) * blend
        if cm < 0:
            target = np.minimum(target, cm + np.maximum(dist - 0.708, 0) * 36)
        target[(blend > 0) & (np.abs(target - cm) < 0.49)] = cm
        target[reserved] = current[reserved]
        graded[rows, cols] = np.rint(target[vertices]).astype(np.int16)
        plane = field(graded, x, z, frame)
        delta = np.rint(target - plane).astype(int)
        delta[reserved] = 0
        active = (delta != 0) & ~vertices
        if np.any(abs((plane + delta)[dist <= 0.708] - cm) > 0.5):
            raise ValueError("Court moved into a protected corridor")
        fine.extend([int(k), 0, int(d)] for k, d in zip((j * width + i)[active], delta[active]))
    coarse = [[int(i), int(grid.flat[i]), int(graded.flat[i])] for i in np.flatnonzero(grid != graded)]
    return {"coarse": coarse, "fine": sorted(fine)}


def _chunks(folder, draft):
    blocks = read(folder / "visible.json")
    frames = read(folder / "fragment-frames.json")["frames"]
    tape = np.memmap(folder / "visible.bin", mode="r", dtype=FACES)
    ink = np.memmap(folder / "corners.bin", mode="r", dtype="u1").reshape(-1, 3, 4)
    order = np.memmap(folder / "ordinals.u32", mode="r", dtype="<u4") if draft else None
    if len(blocks) != len(frames) or len(tape) != len(ink) or draft and len(tape) != len(order):
        raise ValueError("Incomplete court detail")
    at = 0
    seen = set()
    for block, frame in zip(blocks, frames):
        key = tuple(block[:2])
        lo, at = at, at + block[-1]
        if key not in PAGES:
            continue
        if key in seen or block[2] != 0 or frame[4] != 0.001 or draft and frame[6]:
            raise ValueError("Changed course frame or planting mask")
        seen.add(key)
        yield key, block, frame, tape[lo:at], ink[lo:at], order[lo:at] if draft else None
    if seen != PAGES or at != len(tape):
        raise ValueError("Missing court page")


def _profile(sites, bases):
    """Use the actual green apron, including the tapered tennis corners."""
    profiles = {}
    for cm, beds in sites:
        keys = TENNIS if cm < 0 else set(BASKET)
        apron = []
        for key in sorted(keys):
            _, _, rows, _, _ = bases[key]
            for row in rows[np.all(rows["ink"] == COURT, axis=1)]:
                points = row["p"]
                apron.append(sh.Polygon(points[:, [0, 2]]))
        margin = []
        for bed in beds:
            near = [g for g in apron if g.distance(bed) < 1.35]
            if not near:
                raise ValueError("Missing course apron")
            limit = sh.union_all([bed, *near]).convex_hull
            margin.append(limit.buffer(0.30 if cm < 0 else 0.245, join_style="mitre"))
        zone = sh.union_all(margin)
        for key in keys:
            profiles[key] = (cm * 10, zone)
    return profiles


def _owner(p):
    return tuple(p.ravel())


def _edges(q):
    return [tuple(sorted((tuple(a), tuple(b)))) for a, b in zip(q, q[[1, 2, 0]])]


def _soil(entry, old, guard):
    """Pair the three source vertices by XZ and original face; do not assume
    local clipped ordinal numbers are the same in two survey captures."""
    _, _, rows, _, order = entry
    original = old[2]
    before = {}
    for v in original[np.isin(original["ink"][:, 3], SOIL)]:
        p = np.rint(v["p"] * 1000).astype(int)
        before[int(v["face"]), _owner(p[:, [0, 2]])] = p
    for i in np.flatnonzero(np.isin(rows["ink"][:, 3], SOIL)):
        v = rows[i]
        p = np.rint(v["p"] * 1000).astype(int)
        shape = sh.Polygon(p[:, [0, 2]] * 0.001)
        if not guard.intersects(shape):
            continue
        source = before.get((int(v["face"]), _owner(p[:, [0, 2]])))
        if source is None:
            raise ValueError("Changed grass topology at a court")
        yield int(order[i]), p, source, shape


def _edge_nodes(edge, zone):
    # Every shared split owns an even number of new points. Consequently
    # every replacement keeps the original face plus child pairs.
    a, b = np.array(edge)
    line = sh.LineString([a[[0, 2]] * 0.001, b[[0, 2]] * 0.001])
    if line.length < 0.1:
        return []
    intersections = line.intersection(zone.boundary)
    if intersections.is_empty:
        return []
    t = sorted(line.project(p, normalized=True) for p in sh.get_parts(intersections) if p.geom_type == "Point")
    t = [p for p in t if 0.008 < p * line.length < line.length - 0.008]
    if len(t) % 2:
        parts = list(zip([0, *t], [*t, 1]))

        def order(span):
            p = line.interpolate(sum(span) * 0.5, normalized=True)
            return zone.distance(p) > 0.01, span[1] - span[0]

        t.append(sum(max(parts, key=order)) * 0.5)
    return [a * (1 - p) + b * p for p in sorted(t)]


def _above(p, level, zone):
    points = []
    for a, b in zip(p, p[[1, 2, 0]]):
        if a[1] > level:
            points.append(a[[0, 2]])
        if (a[1] > level) != (b[1] > level):
            points.append((a + (b - a) * ((level - a[1]) / (b[1] - a[1])))[[0, 2]])
    if len(points) < 3:
        return False
    poly = sh.Polygon(np.asarray(points) * 0.001)
    return poly.is_valid and poly.intersection(zone).area > 1e-6


def _slope_samples(low, zone, values, ground):
    xz = values[:, [0, 2]] * 0.001
    distance = sh.distance(zone, sh.points(xz))
    h = ground(values * 0.001) * 1000 - 7
    limit = low - 103 + np.maximum(0, distance - 0.13) * 340
    result = np.rint(values).astype(int)
    result[:, 1] = np.rint(np.where(distance <= 0.13, limit, np.minimum(limit, h))).astype(int)
    bank = (xz[:, 0] >= 680) & (xz[:, 0] < 689) & (xz[:, 1] > 337) & (xz[:, 1] < 371)
    if low < 0 and bank.any():
        result[bank, 1] = np.rint(np.minimum(h[bank], low - 42 + distance[bank] * 570)).astype(int)
    return result


def _patches(entries, original, sites, draft):
    profiles = _profile(sites, original)
    owners = defaultdict(set)
    fixed, locked = set(), set()
    sources = {}
    faces = {}
    claims = reservations()
    reserved = sh.union_all([sh.box(*r["bounds"]) for r in claims])
    if {page for page, _ in PAGES} & {page for r in claims for page in r["pages"]}:
        raise ValueError("Reserved course page")
    for key in sorted(entries):
        low, zone = profiles[key]
        guard = zone.buffer(7)
        for i, p, old, shape in _soil(entries[key], original[key], guard):
            if not shape.is_valid or shape.area < 1e-7:
                continue
            tag = (*key, i)
            edges = _edges(p)
            if shape.envelope.intersects(reserved):
                fixed.update(map(tuple, p))
                locked.update(edges)
            for point, before in zip(p, old):
                pos = tuple(point)
                if sources.setdefault(pos, tuple(before)) != tuple(before):
                    raise ValueError("Separated source corners merged")
            for edge in edges:
                owners[edge].add(tag)
            faces[tag] = (p, edges)
    # Freeze every copy of a protected endpoint. Elsewhere lower only
    # the substrate. All wall, net, hoop and stripe vertices stay fixed.
    # The cutout is smaller than the source page. A neighbour outside
    # this pass still owns the same endpoint and must keep its elevation.
    boundary = {pt for edge, tags in owners.items() if len(tags) != 2 for pt in edge}
    unsafe = set()
    edits = {}
    samples = {}
    for tag, (p, edges) in faces.items():
        low, zone = profiles[tag[:2]]
        q = p.copy()
        for j, point in enumerate(p):
            loc = tuple(point)
            if loc in fixed:
                q[j] = sources[loc]
            else:
                gap = zone.distance(sh.Point(point[[0, 2]] * 0.001))
                if gap <= 1.1:
                    q[j, 1] = min(point[1], round(low - 102 + max(0, gap - 0.14) * 335))
                if (
                    loc not in boundary
                    and low < 0
                    and 680000 <= point[0] < 689000
                    and 337000 < point[2] < 371000
                ):
                    q[j, 1] = _slope_samples(low, zone, point[None], draft)[0, 1]
        edits[tag] = q
        if sh.Polygon(p[:, [0, 2]] * 0.001).envelope.intersects(reserved) or not _above(q, low - 94, zone):
            continue
        unsafe.add(tag)
        for edge in edges:
            if edge in locked or edge in samples or len(owners[edge]) != 2:
                continue
            cuts = _edge_nodes(edge, zone)
            if cuts:
                samples[edge] = _slope_samples(low, zone, np.asarray(cuts), draft)
    # Only add matched samples along the west bank. Do not split an
    # unpaired edge or replace a defined transition across the hard court.
    for edge, tags in owners.items():
        if len(tags) != 2 or edge in samples or edge in locked:
            continue
        a, b = np.asarray(edge)
        x, _, z = (a + b) * 0.0005
        if not (680.5 < x < 688.5 and 338 < z < 370):
            continue
        low, zone = profiles[next(iter(tags))[:2]]
        if low > 0:
            continue
        length = np.linalg.norm((b - a)[[0, 2]])
        if length < 800:
            continue
        count = min(8, max(2, 2 * int(length / 1400)))
        pts = np.linspace(a, b, count + 2)[1:-1]
        samples[edge] = _slope_samples(low, zone, pts, draft)
    for tag, (p, edges) in faces.items():
        q = edits[tag]
        if tag not in unsafe and all(e not in samples for e in edges):
            if not np.array_equal(q, p):
                yield tag, p, q[None]
            continue
        low, zone = profiles[tag[:2]]
        loop = []
        for j, e in enumerate(edges):
            loop.append(q[j])
            if e in samples:
                loop.extend(samples[e] if tuple(p[j]) == e[0] else samples[e][::-1])
        centre = p.mean(0)
        # The centroid of a steep face can lie metres up the adjacent
        # bank. Use the chord between both boundary crossings as the fan
        # centre instead; it cannot cut back across the painted shoulder.
        if low < 0 and (centre[0] < 689000 or not zone.contains(sh.Point(centre[[0, 2]] * 0.001))):
            ring = np.asarray(loop)
            gaps = sh.distance(zone.boundary, sh.points(ring[:, [0, 2]] * 0.001))
            chord = ring[gaps < 0.002]
            if len(chord) >= 2:
                probe = chord.mean(0)
                if sh.Polygon(p[:, [0, 2]]).buffer(-2).contains(sh.Point(probe[[0, 2]])):
                    centre = probe
        if low < 0 and 680000 < centre[0] < 693000:
            region = sh.Polygon(p[:, [0, 2]] * 0.001).buffer(-0.01)
            rim = sh.get_coordinates(zone)
            bends = rim[sh.contains_xy(region, rim[:, 0], rim[:, 1])]
            if len(bends) and centre[2] < 345000 and not zone.contains(sh.Point(centre[[0, 2]] * 0.001)):
                centre[[0, 2]] = bends.mean(0) * 1000
        mid = _slope_samples(low, zone, centre[None], draft)[0]
        if low < 0 and 680000 < centre[0] < 693000:
            # Enforce clearance at every clipped corner. Solve for the only
            # free ordinate with barycentric weights, leaving shared edges fixed.
            inner = zone.buffer(-0.295, join_style="mitre")
            fit = mid[1]
            for a, b in zip(loop, loop[1:] + loop[:1]):
                tri = np.array([a, b, mid])
                uv = tri[:, [0, 2]] * 0.001
                overlap = sh.Polygon(uv).intersection(inner)
                if overlap.area < 1e-7:
                    continue
                corners = sh.get_coordinates(overlap)
                coeff = np.linalg.solve((uv[:2] - uv[2]).T, (corners - uv[2]).T).T
                weight = 1 - coeff.sum(1)
                selected = weight > 0.0001
                if selected.any():
                    allowed = (low - 27 - coeff[selected] @ tri[:2, 1]) / weight[selected]
                    fit = min(fit, int(np.floor(allowed.min())))
            # Only depress the interior fan pole beneath the green paint.
            if mid[1] - fit > 130:
                raise ValueError("Unresolved west corner")
            mid[1] = fit
        # Meet the fixed concrete kerb on a short transition. Split
        # both triangles sharing a spoke to keep the new edge watertight.
        inside = {}
        for a in loop:
            if low < 0 and tuple(a) in boundary and 682000 < a[0] < 683000 and 337000 < a[2] < 371000:
                length = np.linalg.norm((mid - a)[[0, 2]])
                if length > 440:
                    pos = a + (mid - a) * (210 / length)
                    inside[tuple(a)] = _slope_samples(low, zone, pos[None], draft)[0]
        patch = []
        for a, b in zip(loop, loop[1:] + loop[:1]):
            x, y = inside.get(tuple(a)), inside.get(tuple(b))
            if y is not None:
                patch.append([a, b, y])
                b = y
            if x is not None:
                patch.append([a, b, x])
                a = x
            patch.append([a, b, mid])
        patch = np.array(patch)

        def area(points):
            a, b, c = points[:, :, [0, 2]].transpose(1, 0, 2)
            return (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])

        if np.any(area(patch) * area(p[None]) <= 0):
            raise ValueError("Court seam flipped or collapsed")
        yield tag, p, patch


def course_fans(folder, base):
    """Generate signed replacements after the grade and grass fitting pass."""
    frame = read(folder / "capture.json")["frame"]
    sites = _sites(base)
    if (
        read(base / "capture.json")["frame"] != frame
        or read(folder / "capture.json")["geometry"] != read(SOURCE)["geometry"]
    ):
        raise ValueError("Changed draft frame or WSP")
    entries = {k: row for k, *row in _chunks(folder, True)}
    sources = {k: row for k, *row in _chunks(base, False)}
    ground = Grade(folder, frame, _ground(folder, frame))
    blocks = {}

    def add(tag, p, patch):
        key = tag[:2]
        row, part, *_ = entries[key]
        n, x, y, z, q, total, _ = part
        block = blocks.setdefault(key, [*key, row[3], n, total, 0, [], []])
        origin = np.array([x, y, z]) * 1000

        def encode(a):
            r = np.rint((a - origin) / (q * 1000)).astype(int)
            if np.max(abs(r)) > 32767:
                raise ValueError("Course frame exceeded")
            return r.ravel().tolist()

        if len(patch) % 2 != 1 or len(patch) > 127:
            raise ValueError("Invalid course split")
        block[5] += len(patch) - 1
        block[7].append([tag[2], encode(p), encode(patch)])

    for update in _patches(entries, sources, sites, ground):
        add(*update)
    # src/campus/fields.py: top=.120, green shoulder=.098. The old export
    # had a 90 mm gap. Restore the authored 22 mm gap on the flat panels.
    for key, (first, n) in BASKET.items():
        _, _, rows, inks, order = entries[key]
        pick = np.flatnonzero((order >= first) & (order < first + n))
        if not np.array_equal(order[pick], np.arange(first, first + n)) or not np.all(inks[pick] == COURT):
            raise ValueError("Basketball margin changed")
        for i in pick:
            p = np.rint(rows[i]["p"] * 1000).astype(int)
            if not np.all(p[:, 1] == 290):
                raise ValueError("Margin no longer flat")
            add((*key, int(order[i])), p, (p + [0, 68, 0])[None])
    # Two tennis fragments share one washed-out shoulder. Recover the
    # 22 mm finish and keep the stone shell's 299–300 mm thickness intact.
    for key in sorted(TENNIS):
        _, _, rows, inks, order = entries[key]
        start, n = (946, 139) if key[1] == 10 else (797, 61)
        pick = np.flatnonzero((order >= start) & (order < start + n))
        if not np.array_equal(order[pick], np.arange(start, start + n)) or not np.all(inks[pick] == COURT):
            raise ValueError("Changed tennis shoulder")
        for i in pick:
            p = np.rint(rows[i]["p"] * 1000).astype(int)
            low, high = (-3410, -3117) if key[1] == 10 else (-3423, -3396)
            if np.min(p[:, 1]) < low or np.max(p[:, 1]) > high:
                raise ValueError("Regrade a changed tennis corner")
            adjusted = p.copy()
            adjusted[:, 1] = -3342
            add((*key, int(order[i])), p, adjusted[None])
    # These six XZ pairs are the top and bottom endpoints of a shared
    # side wall. Each pair moves by exactly the same amount. No lateral
    # displacement, new vertices, holes or contact changes.
    tops = {
        (686300, 342000): (-3109, -3409),
        (686600, 354800): (-3318, -3618),
        (686800, 367700): (-3181, -3481),
        (686500, 348400): (-3254, -3553),
        (686600, 351600): (-3313, -3613),
        (686400, 345200): (-3191, -3490),
    }
    key = ("ec4a37262530d077", 10)
    _, _, rows, inks, order = entries[key]
    bound = set()
    for i in np.flatnonzero((order >= 626) & (order < 946)):
        p = np.rint(rows[i]["p"] * 1000).astype(int)
        adjusted = p.copy()
        for j, (x, h, z) in enumerate(p):
            pair = tops.get((x, z))
            if pair is None:
                continue
            if h not in pair or not np.all(inks[i] == [121, 123, 114, 0]):
                raise ValueError("Stale stone edge")
            adjusted[j, 1] += -3370 - pair[0]
            bound.add((x, h, z))
        if not np.array_equal(p, adjusted):
            add((*key, int(order[i])), p, adjusted[None])
    if len(bound) != 12:
        raise ValueError("Incomplete stone column")
    for block in blocks.values():
        if len({r[0] for r in block[7]}) != len(block[7]):
            raise ValueError("Duplicated course seam")
        block[7].sort(key=lambda r: r[0])
    return [blocks[k] for k in sorted(blocks)]
