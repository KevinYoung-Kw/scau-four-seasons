# SPDX-License-Identifier: GPL-3.0-only
"""Rebuild the wet-to-dry section of a replacement road beside a lake.

Indices in the recipe refer to original faces, not temporary, proximity-
sorted points. Every edit addresses the final local-frame integer triangle.
Second-band islands are removed only after proving full new coverage.
"""

from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely as sh

from shore_road import road
from shore_support import bed, certify, faces, green_section, station_mesh
from stitch import odd, signed
from survey import read


class Source:
    def __init__(self, entry, blocks, frames, ordinal, v, offsets):
        (self.idx,) = [i for i, b in enumerate(blocks) if b[:5] == entry["key"]]
        first, last = offsets[self.idx : self.idx + 2]
        self.frame = frames[self.idx]
        self.origin = np.asarray(self.frame[1:4])
        self.step = self.frame[4]
        if self.frame[6] or self.step not in (0.0005, 0.001):
            raise ValueError("invalid shore source")
        self.index = {int(ordinal[k]): k for k in range(first, last)}
        if len(self.index) != last - first:
            raise ValueError("ambiguous shore face")
        self.ink = {i: tuple(v["ink"][k]) for i, k in self.index.items()}
        self.local = {}
        self.points = {}
        for i, k in self.index.items():
            p = v["p"][k].astype(float)
            local = np.rint((p - self.origin) / self.step).astype(int)
            if abs(p - self.origin - local * self.step).max() > 0.0001:
                raise ValueError("noncanonical shore coordinates")
            self.local[i] = local.ravel().tolist()
            self.points[i] = np.rint(p * 1000).astype(int)
        self.edits = {}

    def emit(self, i, group):
        if i in self.edits:
            raise ValueError("duplicate shore parent")
        data = []
        if group:
            if len(group) > 127 or len(group) % 2 != 1:
                raise ValueError("invalid replacement count")
            local = np.rint(
                (np.asarray(group) * 0.001 - self.origin) / self.step
            ).astype(int)
            if abs(local).max() > 32767:
                raise ValueError("shore outside local frame")
            data = local.ravel().tolist()
        self.edits[i] = [i, self.local[i], data]

    def chain(self, keys, code):
        if any(self.ink[i][3] != code for i, _ in keys):
            raise ValueError("changed survey material")
        return np.stack([self.points[i][j] for i, j in keys])

    def allocate(self, rows, parents, rgb, wall=False):
        """Nearest original face, preserving the WSP pair address model."""
        if any(self.ink[i] != rgb for i in parents):
            raise ValueError("invalid shoreline palette")
        orig = np.array([self.points[i] for i in parents])
        centers = orig.mean(1)
        bins = [[] for _ in parents]
        vertical = np.array([signed(t) == 0 for t in orig])
        for face in rows:
            d = np.linalg.norm(centers - face.mean(0), axis=1)
            if wall:
                d += 5000 * (vertical != (signed(face) == 0))
            # Small bias toward an underused source, with enough headroom
            # for assigning parity and one exact collinear split.
            j = min(
                (i for i, g in enumerate(bins) if len(g) < 115),
                key=lambda k: d[k] + len(bins[k]) * 8,
            )
            bins[j].append(face)
        unpaired = [i for i, g in enumerate(bins) if g and not len(g) % 2]
        while unpaired:
            a = unpaired.pop()
            if not unpaired and odd(bins[a]):
                break
            targets = unpaired or [i for i, g in enumerate(bins) if not g]
            b = min(targets, key=lambda i: np.linalg.norm(centers[a] - centers[i]))
            if b in unpaired:
                unpaired.remove(b)
            j = np.argmin([np.linalg.norm(t.mean(0) - centers[b]) for t in bins[a]])
            bins[b].append(bins[a].pop(j))
        for i, g in zip(parents, bins):
            self.emit(i, g)


def fill(points):
    """Constrained end fan. Keep every measured corner of the joining rim."""
    lookup = {tuple(p[::2]): p for p in points}
    shape = sh.Polygon(list(lookup))
    if len(points) != len(lookup) or not shape.is_valid or shape.area <= 0:
        raise ValueError("invalid shore tie-in")
    out = []
    for tri in sh.get_parts(sh.constrained_delaunay_triangles(shape)):
        t = np.stack([lookup[tuple(x)] for x in sh.get_coordinates(tri)[:3]])
        out.append(t if signed(t) > 0 else t[[0, 2, 1]])
    return out


def regrade(original, coords):
    face = original.copy()
    for p in face:
        p[1] = coords.get(tuple(p[::2]), p[1])
    return face


def weld(source, ids, coords):
    for i in ids:
        face = regrade(source.points[i], coords)
        if not np.array_equal(face, source.points[i]):
            source.emit(i, [face])


def drape_ends(wings, joins, height):
    """Split both owners of a buried chord. Do not move an external seam.

    Work in centimetres at each new support knot. Leave two centimetres
    of the 8 cm walking budget for quantisation and the inward road tie.
    Ignore up to 4 cm of linear drift due to an existing kerb at a tip.
    """
    rows = [list(wings), *([t] for t in joins)]
    for _ in range(32):
        links = defaultdict(list)
        for k, triangles in enumerate(rows):
            for j, t in enumerate(triangles):
                for i in range(3):
                    a, b, c = np.roll(t, -i, axis=0)
                    edge = tuple(sorted((tuple(a), tuple(b))))
                    links[edge].append((k, j, a, b, c))
        if any(len(d) > 2 for d in links.values()):
            raise ValueError("ambiguous tie-in edge")
        keys = [e for e, d in links.items() if len(d) == 2 and d[0][0] == 0]
        if not keys:
            break
        left, right = np.stack(keys).transpose(1, 0, 2)
        probes = np.linspace(left, right, 13, axis=1)[:, 2:-2]
        gap = height(probes) - probes[:, :, 1]
        near = np.linspace(
            height(left) - left[:, 1], height(right) - right[:, 1], 13, axis=1
        )[:, 2:-2]
        gap -= np.clip(near, 0, 40)
        ei, qi = np.unravel_index(gap.argmax(), gap.shape)
        if gap[ei, qi] < 60:
            break
        mid = np.rint(probes[ei, qi] / 10).astype(int) * 10
        mid[1] = round(float(height(mid)) * 0.1) * 10 + 10
        for k, j, a, b, c in links[keys[ei]]:
            first = np.stack([a, mid, c])
            second = np.stack([mid, b, c])
            if min(signed(first), signed(second)) <= 0:
                raise ValueError("folded shore transition")
            rows[k][j] = first
            rows[k].append(second)
    else:
        raise ValueError("shore tie has not converged")
    for patches in rows[1:]:
        if not odd(patches):
            raise ValueError("cannot preserve tie-in face pairs")
    return rows


def assemble(bank, west, desc, ties, height, rail):
    p = bank.points
    if any(i in p for i in desc["retired"]):
        raise ValueError("the previous lane apron is still present")
    water = bank.chain(desc["waterline"], 3)
    top = water.copy()
    low = water.copy()
    top[:, 1] = p[438][2, 1]
    low[:, 1] = p[438][0, 1]
    if np.ptp(water[:, 1]) != 0 or not low[0, 1] < water[0, 1] < top[0, 1]:
        raise ValueError("invalid shoreline or coping elevation")
    bottom, roadside, width = station_mesh(top, rail)
    rings = green_section(bottom, roadside, width, height)
    stone, grass = [], []

    def quad(a, b, c, d):
        stone.extend([np.stack([a, b, c]), np.stack([a, c, d])])

    # Keep the exposed wall a single sheet. No vertical physics or second
    # water surface. Its original lower edge must remain under water.
    for a, b, c, d in zip(low, low[1:], top[1:], top):
        quad(b, a, d, c)
    for a, b, c, d in zip(bottom, bottom[1:], rings[0], rings[0, 1:]):
        if a[1] != c[1]:
            stone.append(np.stack([b, a, c]))
        if b[1] != d[1]:
            stone.append(np.stack([b, c, d]))
    for band, face in faces(rings):
        if signed(face) <= 0:
            raise ValueError("folded bank")
        (grass if band else stone).append(face)
    # Use the still-installed joint on the adjoining fragment. The old
    # lawn was 328 mm lower than the paving at this edge.
    border = [west.points[i][j] for i, j in ties["outer"]]
    coords = {tuple(q[::2]): q[1] for q in border}

    def tied(q):
        a = q.copy()
        a[1] = round(float(height(a)))
        coords[tuple(a[::2])] = a[1]
        return a

    toe = tied(p[42][2])
    start = tied(border[0])
    a = tied(p[220][1])
    b = p[220][2]
    weld(west, ties["faces"], coords)
    wings = fill([toe, start, a, b, *rings[::-1, 0]])
    stone.append(np.stack([top[0], toe, p[418][1]]))
    # The far transition meets a second terrain and paving pair. Weld
    # all copies of those two vertices, including the continuing bank.
    end = tied(p[240][0])
    e = tied(p[61][2])
    r = p[240][2]
    weld(bank, desc["wing"], coords)
    wings.extend(fill([*rings[:, -1], r, end, e]))
    stone.append(np.stack([top[-1], e, p[401][0]]))
    adj = [(west, i) for i in ties["ties"]] + [(bank, i) for i in desc["ties"]]
    joins = [regrade(src.points[i], coords) for src, i in adj]
    wings, *panels = drape_ends(wings, joins, height)
    for (src, i), panel in zip(adj, panels, strict=True):
        src.emit(i, panel)
    grass.extend(wings)
    paving = fill([b, *bank.chain(desc["asphalt"], 5), *rings[-1, ::-1]])
    bank.allocate(grass, desc["grass"], (153, 183, 97, 4))
    bank.allocate(stone, desc["stone"], (179, 171, 146, 0), True)
    bank.allocate(paving, desc["paving"], (181, 173, 153, 0))
    return rings, wings, grass + stone + paving, round(min(width)), np.stack([b, r])


def seal(triangles, fragments):
    """Band one contains tiny trim triangles, not a coarser copy of band zero."""
    rows = np.array(triangles)
    usable = np.cross(rows[:, 1] - rows[:, 0], rows[:, 2] - rows[:, 0])[:, 1]
    polygons = sh.polygons(rows[usable > 0, :, ::2])
    footprint = sh.union_all(polygons)
    if (
        not footprint.is_valid
        or footprint.geom_type != "Polygon"
        or len(footprint.interiors)
    ):
        raise ValueError("hole in reassembled shore")
    if abs(sh.area(polygons).sum() - footprint.area) > 0.5:
        raise ValueError("overlap within reassembled shore")
    area = 0
    for part, ids in fragments:
        for i in ids:
            cut = sh.Polygon(part.points[i][:, ::2])
            if (
                part.ink[i] not in [(179, 171, 146, 0), (181, 173, 153, 0)]
                or cut.area == 0
                or cut.difference(footprint).area > 0.5
            ):
                raise ValueError("cannot retire a visible shoreline fragment")
            area += cut.area
            part.emit(i, [])
    return round(footprint.area * 1e-6, 4), round(area * 1e-6, 4)


def plan(capture, grade, atlas, v, blocks, frames, ordinal, reserved):
    from game_relief import ENGINE

    recipe = read(Path(__file__).with_name("shore_section.json"))
    offsets = np.r_[0, np.cumsum([q[-1] for q in blocks])]

    def part(row):
        if row["key"][0] in reserved:
            raise ValueError("shore section overlaps another parcel")
        return Source(row, blocks, frames, ordinal, v, offsets)

    bank, west = part(recipe["bank"]), part(recipe["west"])
    islands = [(part(row), row["faces"]) for row in recipe["shards"]]
    key, chunk, *_ = recipe["bank"]["key"]
    asset, rail, stats = road(ENGINE, atlas, recipe["road"], grade)
    wet = bank.chain(recipe["bank"]["waterline"], 3)
    boundary = np.concatenate([wet, rail])
    limits = np.r_[boundary.min(0)[::2] * 0.001 - 7, boundary.max(0)[::2] * 0.001 + 7]
    height = bed(capture, grade, limits)
    rings, wings, triangles, width, kerbs = assemble(
        bank, west, recipe["bank"], recipe["west"], height, rail
    )
    area, covered = seal(triangles, islands)
    records, check = certify(rings, wings, height, key, chunk, kerbs)
    edits, claimed = {}, set()
    for item in [bank, west, *[p for p, _ in islands]]:
        edits[item.idx] = list(item.edits.values())
        claimed.update(item.index[i] for i in item.edits)
    receipt = {
        "place": recipe["place"],
        "page": key,
        "fragment": recipe["bank"]["key"][3],
        "road": stats,
        "contact": check,
        "areaM2": area,
        "minimumWidthMM": width,
        "sourceFaces": len(claimed),
        "coveredIslands": sum(len(q) for _, q in islands),
        "coveredM2": covered,
    }
    return edits, claimed, records, asset, receipt
