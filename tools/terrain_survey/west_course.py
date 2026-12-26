# SPDX-License-Identifier: GPL-3.0-only
"""Reconcile a surveyed paved street, an oblique footway and its landing.

Read transverse sections from the signed road, including the deformed
north-west bridge approach. Keep the three-dimensional apron fixed. One
crossfall function drives both the relief samples and the painted bands.
"""

import itertools
from pathlib import Path

import numpy as np
import shapely as sh
from shore_road import road_primitive
from survey import read


def ribbon(p, start, count):
    """Eight adjacent strips with both triangles and original winding."""
    pairs = p[start : start + 16 * count].reshape(8, count, 2, 3, 3)
    rows = np.concatenate((pairs[:, :, 0, 0], pairs[-1:, :, 1, 2]), axis=0)
    last = np.concatenate((pairs[:, -1, 0, 1], pairs[-1:, -1, 0, 2]), axis=0)
    all_rows = np.concatenate((rows.swapaxes(0, 1), last[None]), axis=0)
    a = all_rows[:-1, :-1]
    b = all_rows[1:, :-1]
    c = all_rows[1:, 1:]
    d = all_rows[:-1, 1:]
    check = np.stack((np.stack((a, b, c), 2), np.stack((a, c, d), 2)), 2)
    if not np.array_equal(check, pairs.swapaxes(0, 1)):
        raise ValueError("changed street diagonal or unwelded lane")
    return all_rows


def fade(x):
    t = x.clip(0, 1)
    return t * t * (3 - 2 * t)


class Course:
    def __init__(self, engine, atlas):
        self.recipe = read(Path(__file__).with_name("west_course.json"))
        self.source = source = self.recipe["road"]
        self.entrance = e = self.recipe["entrance"]
        self.part = road_primitive(engine, atlas, source)
        self.ramp = road_primitive(engine, atlas, {**source, "part": e["part"]})
        self.bank = road_primitive(engine, atlas, self.recipe["bank"])
        site = self.recipe["frontage"]
        self.lawn = road_primitive(engine, atlas, site)
        self.lake = road_primitive(
            engine, atlas, {**self.recipe["bank"], "part": site["kerb"]}
        )
        self.old = road_primitive(
            engine, atlas, {**self.recipe["bank"], "part": site["oldRoad"]}
        )
        self.origin = np.array(e["axis"])
        triangles = self.part.positions()[self.part.index]
        strips = [ribbon(triangles, *r) for r in source["ribbons"]]
        anchors = np.vstack([s[0, 4] for s in strips] + [strips[-1][-1, 4]])
        if not np.array_equal(np.rint(anchors * 1000), source["controls"]) or any(
            not np.array_equal(u[-1], v[0]) for u, v in itertools.pairwise(strips)
        ):
            raise ValueError("changed bridge approach or street course")
        self.grid = g = np.concatenate([s[:-1] for s in strips] + [strips[-1][-1:]])
        self.axis = sh.LineString(g[:, 4, ::2])
        self.distance = np.r_[
            0, np.cumsum(np.linalg.norm(np.diff(g[:, 4, ::2], axis=0), axis=1))
        ]
        self.width = np.linalg.norm(g[:, 8, ::2] - g[:, 4, ::2], axis=1)
        if (
            not np.allclose(self.width, 3.7, atol=0.019)
            or np.ptp(g[16:, :, 1], axis=1).max() > 0.001
        ):
            raise ValueError("changed street width or camber")
        self.kerb = g[:, 8]
        if np.any(np.diff(self.kerb[:, ::2], axis=0) <= 0):
            raise ValueError("non-monotonic curb")

    def verify_sill(self, folder):
        """A later apron supersedes hs40/install.py. Bind the deployed one."""
        entries = read(folder / "active.json")
        n = 0
        found = []
        for _, count, tag, _ in entries:
            if tag == self.entrance["support"]:
                found.append((n, count))
            n += count
        ((offset, count),) = found
        triangles = np.memmap(folder / "active.bin", mode="r", dtype="<f4").reshape(
            -1, 3, 3
        )
        actual = triangles[offset : offset + count].reshape(-1, 3)
        corners = np.unique(np.rint(actual.astype(float) * 1000).astype(int), axis=0)
        if (
            count != 2
            or len(corners) != 4
            or not np.array_equal(
                corners[:, :2],
                np.repeat(
                    np.rint(np.array(self.entrance["landing"]) * 1000), 2, axis=0
                ),
            )
            or not np.array_equal(corners[:, 2], [-386130, -382930, -386190, -382990])
        ):
            raise ValueError("recheck changed west apron")
        return triangles[offset : offset + count]

    def address(self, x, z):
        """Station and signed distance from the road centre. Inland is +."""
        points = np.stack((x, z), axis=-1)
        xy = sh.points(points)
        s = sh.line_locate_point(self.axis, xy)
        line = self.grid[:, 4, ::2]
        a = np.searchsorted(self.distance, s, side="right").clip(1, len(line) - 1) - 1
        t = line[a + 1] - line[a]
        cross = (x - line[a, 0]) * t[..., 1] - (z - line[a, 1]) * t[..., 0]
        side = np.copysign(sh.distance(self.axis, xy), cross)
        return s, side

    def level(self, s, d):
        # The shared approach has a variable crossfall. Sample its eight
        # original ribbons instead of forcing a second, flat junction.
        i = (
            np.searchsorted(self.distance, s, side="right").clip(
                1, len(self.distance) - 1
            )
            - 1
        )
        v = (s - self.distance[i]) / (self.distance[i + 1] - self.distance[i])
        strip = (4 + d * (4 / 3.7)).clip(0, 8)
        j = strip.astype(int).clip(0, 7)
        u = strip - j
        g = self.grid
        a, b, c, h = g[i, j, 1], g[i + 1, j, 1], g[i + 1, j + 1, 1], g[i, j + 1, 1]
        return a + (b - a) * v + (h - a) * u + (a + c - b - h) * np.minimum(u, v)

    def path(self, x, z):
        """Interpolate each tread from its own kerb crossing to the apron.
        Converge to the same axis before arriving at the landing, without
        twisting either lip of the footway into the artificial embankment.
        """
        e = self.entrance
        (end, h), (sill, top) = e["landing"]
        toe = np.interp(z, self.kerb[:, 2], self.kerb[:, 0])
        low = np.interp(z, self.kerb[:, 2], self.kerb[:, 1])
        # End the skew in a level turnout at the foot of the slope. If
        # each verge climbs immediately from its own toe, the street's
        # diagonal becomes a 45% crossfall into the door jamb. Follow the
        # signed street edge up to the turnout, then climb as one plane.
        centre = np.interp(toe, *self.origin.T)
        right = centre + e["width"] / 2 - e["turnoutInset"]
        common = np.interp(right, self.kerb[:, 2], self.kerb[:, 0])
        origin = np.maximum(toe, common)
        floor = np.interp(origin, self.kerb[:, 0], self.kerb[:, 1])
        span = np.maximum(1, end - origin)
        t = ((x - origin) / span).clip(0, 1)
        grade = (top - h) / (sill - end)
        length = h - floor
        start = 0.085
        finish = 0.145
        rise = (length - finish * 0.5 * span * grade) / (1 - 0.5 * (start + finish))
        arc = rise * (
            t - np.minimum(t, start) + np.minimum(t, start) ** 2 / (2 * start)
        )
        arc += (span * grade - rise) * np.maximum(t - 1 + finish, 0) ** 2 / (2 * finish)
        # Keep the grade at a shallow oblique kerb even after levelling.
        # The 4 cm fillet avoids a crease where the two profiles meet.
        crown = np.maximum(low, floor + arc)
        blend = np.maximum(0, 0.04 - np.abs(low - floor - arc)) ** 2 / 0.16
        y = np.where(x >= end, np.minimum(top, h + (x - end) * grade), crown + blend)
        distance = np.abs(z - np.interp(x, *self.origin.T)) - e["width"] / 2
        return y, distance

    def level_at(self, x, z, previous):
        s, d = self.address(x, z)
        y = self.level(s, d)
        lo, start, end, hi = self.source["shoulders"]
        w = fade((s - lo) / (start - lo)) * fade((hi - s) / (hi - end))
        # Feather only outside the two kerbs. Widen the hill transition
        # where the obsolete bank rises above the entire uphill lane.
        shoulder = np.where(d >= 0, 1.8, 0.80 + 0.38 * fade((s - 6) / 5))
        edge = np.where(d >= 0, 3.92, 4.08)
        road = w * fade((edge + shoulder - abs(d)) / shoulder)
        walk, edge = self.path(x, z)
        limit = self.entrance["landing"][0][0]
        join = fade((x - self.origin[0, 0]) / 2) * fade((limit + 1.0 - x) / 1.0)
        ramp = join * fade((1.42 - edge) / 1.22) * (d > 3.7)
        # Never touch the apron interior or an unrelated bridge span.
        value = previous + road * (y - 0.012 - previous)
        return value + ramp * (walk - 0.012 - value)

    def revised_parts(self, grade):
        """Keep topology, trim and bottom skirts. Replace only the signed
        west footway and exposed turf. Never reshape the existing landing.
        """
        e = self.entrance
        begin, end = e["first"], e["end"]
        rows = self.ramp.index[begin:end]
        ids = np.unique(rows)
        if (
            np.isin(self.ramp.index[:begin], ids).any()
            or np.isin(self.ramp.index[end:], ids).any()
        ):
            raise ValueError("unrelated entrance shares the west trim")
        xyz = self.ramp.positions()[ids]
        x, y, z = xyz.T
        apron, edge = self.path(x, z)
        if abs(edge + e["width"] / 2).max() > 1.62 or len(ids) != 652:
            raise ValueError("west apron has changed width")
        s, d = self.address(x, z)
        road = self.level(s, d)
        # Start the clinker below the street so one continuous face owns
        # the junction. Retain the original expansion strips and skirts.
        foot = np.where(d > 3.70, apron, road) - 0.026 * (1 - fade((d - 3.74) / 0.24))
        seams = np.isin(ids, self.ramp.index[end - 50 : end])
        unique, inv = np.unique(
            np.rint(xyz[:, ::2] * 1000), axis=0, return_inverse=True
        )
        height = np.full(len(unique), -np.inf)
        np.maximum.at(height, inv, y)
        drop = height[inv] - y
        if np.any((drop > 0.01) & (abs(drop - 0.87) > 0.002)):
            raise ValueError("different skirt thickness")
        from street_clearance import fit_toe
        from street_turn import lane_tip, turn

        junction = turn(self, grade)
        foot = fit_toe(self, junction, rows[:-50], ids, foot)
        levels = foot + seams * 0.006 - np.where(drop > 0.01, drop, 0)
        ramp = regrade({**self.source, "part": e["part"]}, self.ramp, ids, levels)
        spec = self.recipe["bank"]
        if len(self.bank.index) != spec["faces"]:
            raise ValueError("west bank needs re-survey")
        turf = self.bank.index[: spec["turf"]]
        ids = np.unique(turf)
        xyz = self.bank.positions()[ids]
        x, y, z = xyz.T
        s, d = self.address(x, z)
        apron, edge = self.path(x, z)
        target = grade(xyz) - 0.018 - np.clip((-x - 1109) / 2, 0, 1) * 0.105
        # A chord crossing the kerb must stay under the more closely
        # sampled footway and the three-dimensional street profile.
        target = np.where(
            (d < 4.30) & (d > -4.30),
            np.minimum(target, self.level(s, d) - 0.112),
            target,
        )
        limit = (d > 3.35) & (edge < 0.7) & (x >= self.origin[0, 0])
        target = np.where(limit, np.minimum(target, apron - 0.064), target)
        mask = (s > self.source["shoulders"][0]) & (
            (abs(d) < 6.3) | ((edge < 1.8) & (d > 3))
        )
        bank = regrade(
            spec, self.bank, ids, np.where(mask, np.minimum(2.865, target), y)
        )
        bank["bank"] = [spec["turf"]]
        return ramp, bank, junction, lane_tip(self, grade)


def regrade(source, part, ids, level, *, bank=False):
    original = part.positions()
    mm = np.rint(original[ids] * 1000).astype(int)
    target = np.rint(level * 1000).astype(int)
    changed = target != mm[:, 1]
    high = target - mm[:, 1]
    if high.max() > (5300 if bank else 2000) or high.min() < -2000:
        i = np.argmax(abs(target - mm[:, 1]))
        raise ValueError(
            f"unsafe vertical displacement {source['part']} {mm[i]} -> {target[i]}"
        )
    return {
        "asset": source["asset"],
        "part": source["part"],
        "sha256": source["sha256"],
        "vertices": len(original),
        "rows": np.column_stack((ids, mm, target))[changed].tolist(),
    }


def covered(course, blocks, frames, ordinal, v, reserved):
    """Retire only named grass which is wholly replaced in projection.
    The signed hsyard bank must have a continuous upward surface here.
    """
    spec = course.recipe["shadowed"]
    (ix,) = [i for i, b in enumerate(blocks) if b[:5] == spec["key"]]
    _, x, y, z, step, _, locked, *_ = frames[ix]
    if locked or spec["key"][0] in reserved or step != 0.002:
        raise ValueError("protected street parcel")
    a = sum(row[-1] for row in blocks[:ix])
    indices = {int(ordinal[k]): k for k in range(a, a + blocks[ix][-1])}
    n = course.recipe["bank"]["turf"]
    mesh = course.bank.positions()[course.bank.index[:n]]
    cross = np.cross(mesh[:, 1] - mesh[:, 0], mesh[:, 2] - mesh[:, 0])
    if np.any(cross[:, 1] <= 0):
        raise ValueError("west turf no longer continuous")
    outline = sh.union_all(sh.polygons(mesh[:, :, [0, 2]]))
    sh.prepare(outline)
    edits = []
    used = set()
    total = 0.0
    for face in spec["soil"]:
        k = indices[face]
        p = v[k]["p"].astype(float)
        original = np.rint((p - [x, y, z]) / step).astype(int)
        shape = sh.Polygon(p[:, ::2])
        if (
            v[k]["ink"][3] != 4
            or k in used
            or shape.area <= 0.01
            or not outline.covers(shape)
            or np.max(abs(original * step + [x, y, z] - p)) > 0.0001
        ):
            raise ValueError("unproven grade overlap")
        total += shape.area
        used.add(k)
        edits.append([face, original.ravel().tolist(), []])
    return ix, edits, used, {"areaM2": round(total, 4), "faces": len(used)}


def verge(course, surface, blocks, capture, frame, expected):
    """Join the open turf boundary *inside* the actual 170 mm curb skirt.
    One target per shared corner. Preserve every incident face and source
    address, even at the change in tile origin and quantisation step.
    """
    from soil_patch import locked_sites

    desc = course.recipe["verge"]
    old = np.asarray(desc["edgeMM"], dtype=float) * 0.001
    s, d = course.address(old[:, 0], old[:, 2])
    if (np.diff(s) <= 0).any() or d.min() < -4.4 or d.max() > -4:
        raise ValueError("changed west verge")
    # Offset from the actual mitered edge rather than a second centreline.
    edge, axis = [
        np.column_stack(
            [np.interp(s, course.distance, course.grid[:, row, j]) for j in (0, 2)]
        )
        for row in (0, 4)
    ]
    pts = old.copy()
    pts[:, ::2] = np.rint((edge + (edge - axis) * (0.082 / 3.7)) * 500) * 0.002
    pts[:, 1] = np.rint(expected(pts) * 500) * 0.002
    if abs(pts - old).max() > 1.0 or locked_sites(capture, frame, dict(enumerate(pts))):
        raise ValueError("west verge intersects a protected parcel")
    t = np.linspace(0, 1, 129)[None, :, None]
    check = pts[:-1, None] * (1 - t) + t * pts[1:, None]
    _, side = course.address(check[:, :, 0], check[:, :, 2])
    if side.max() > -3.74 or side.min() < -3.83:
        raise ValueError("skirt cannot conceal a turf lip")
    p = surface.points
    owners = surface.chunks[surface.raw]
    blocks_at = {
        i
        for i, r in enumerate(blocks)
        if [r[0], r[1], r[3]] in desc["owners"] and r[2] == 0
    }
    affected = np.zeros(len(p), dtype=bool)
    nearby = np.flatnonzero(
        (abs(p[:, :, 0] + 1102) < 22).any(1) & (abs(p[:, :, 2] + 368) < 23).any(1)
    )
    match = np.rint(p[nearby] * 1000).astype(int)
    history = []
    for target, prior, count in zip(pts, desc["edgeMM"], desc["copies"], strict=True):
        local, j = np.nonzero((match == prior).all(2))
        ix = nearby[local]
        if (
            len(ix) != count
            or set(owners[ix]) - blocks_at
            or np.any(surface.v["ink"][surface.raw[ix], 3] != 4)
        ):
            raise ValueError("unbound or shared non-turf verge")
        history.append(set(ix))
        p[ix, j] = target
        surface.is_edit[ix] = True
        affected[ix] = True
        surface.touched.update(map(int, ix))
    if any(len(a & b) != 1 for a, b in itertools.pairwise(history)):
        raise ValueError("bank is no longer open")
    q = p[affected]
    if np.any(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0])[:, 1] <= 0.0001):
        raise ValueError("inverted west turf")
    # These verified single-owner edges terminate under the road skirt.
    # Drape them with the same cut profile as paired edges elsewhere.
    row = np.rint(pts * 1000).astype(int)
    # The inlet shares a turf edge with the adjacent, finer block.
    # Refit both owners; the edge may differ by 1 mm in Y but its XZ
    # and neighbouring footway must match the surveyed turnout.
    lip = course.entrance["shoulder"]
    (chunk,) = [i for i, r in enumerate(blocks) if r[:5] == lip["source"]]
    pad = (owners == chunk) & np.isin(surface.ordinal[surface.raw], lip["grass"])
    if (
        pad.sum() != len(lip["grass"])
        or np.any(surface.v["ink"][surface.raw[pad], 3] != 4)
        or surface.frames[chunk][4] != 0.001
    ):
        raise ValueError("different turnout grass")
    surface.west_blocks = blocks_at | {chunk}
    surface.open_bank = {
        tuple(sorted((tuple(a), tuple(b)))) for a, b in itertools.pairwise(row)
    }
    # One edge met the triangulation now buried by the imported bank.
    # The neighbour must be an actual retired face, never just invisible
    # from one particular camera. The other edges remain two-sided.
    mate = lip["hiddenMate"]
    (owner,) = [
        i for i, b in enumerate(blocks) if b[:5] == course.recipe["shadowed"]["key"]
    ]
    if not any(r[0] == mate and not r[2] for r in surface.repairs[owner]):
        raise ValueError("turnout shoulder is not a free edge")
    (key,) = np.flatnonzero((surface.chunks == owner) & (surface.ordinal == mate))
    under = np.rint(surface.v["p"][key].astype(float) * 1000).astype(int)
    rim = np.rint(p[pad] * 1000).astype(int)
    adjacent = []
    for tri in rim:
        for a, b in zip(tri, np.roll(tri, -1, axis=0), strict=True):
            for j, q in enumerate(under):
                r = under[j - 1]
                if (
                    np.array_equal(a[::2], q[::2])
                    and np.array_equal(b[::2], r[::2])
                    and max(abs(a[1] - q[1]), abs(b[1] - r[1])) <= 1
                ):
                    adjacent.append(tuple(sorted((tuple(a), tuple(b)))))
    if len(adjacent) != 1:
        raise ValueError(
            f"changed turnout edge at {lip['source']} near {course.entrance['arrival']['p']}"
        )
    surface.open_bank.update(adjacent)
    return affected | pad, {
        "shoulder": int(pad.sum()),
        "corners": len(old),
        "incidents": int(affected.sum()),
        "lengthM": round(
            float(np.linalg.norm(np.diff(pts[:, ::2], axis=0), axis=1).sum()), 3
        ),
        "insideMM": [
            round(float(-side.max() * 1000) - 3700),
            round(float(-side.min() * 1000) - 3700),
        ],
    }
