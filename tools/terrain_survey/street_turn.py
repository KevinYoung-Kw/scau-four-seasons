# SPDX-License-Identifier: GPL-3.0-only
"""Assemble the existing west junction and the road edge above the lake.

The west approach was drawn before the through road and the pedestrian
square acquired their final contact levels. Keep both fixed; drape the turn
onto them and continue the outer lane over narrow gaps in the coarse bed.
"""

import numpy as np
from street_clearance import graded
from west_course import fade, regrade, ribbon


def lane_tip(course, grade):
    """The footprint of the lower stair is independent of the road.
    Carry the 10 cm lane reveal to its single tip over the older 2 m cell
    so the 1 m turn can meet both that step and the foot of the square."""
    lake = course.lake
    ids = lake.index[0, 2:3]
    points = lake.positions()[ids]
    if np.flatnonzero((lake.index == ids[0]).any(1)).tolist() != [0, 1]:
        raise ValueError("lane corner joined to a different surface")
    spec = {**course.recipe["bank"], "part": course.recipe["frontage"]["kerb"]}
    return regrade(spec, lake, ids, grade(points) + 0.100)


def approach(course, grade):
    """First six lane bays and their existing 52 cm walk, up to the
    change in road width. Keep the stair landing and old walls intact."""
    lake = graded(course.lake, lane_tip(course, grade))
    if not np.array_equal(
        lake[:12:2, 0], lake[68 + 2 * np.array([0, 6, 14, 22, 30, 39]), 0]
    ):
        raise ValueError("changed lake approach")
    return np.vstack([lake[:12], lake[68:170]])


def meet_lane(course, pts, grade):
    """Fit the square below the angled branch, blending outwards from
    the true edges instead of extending a plane behind the corner."""
    from shore_support import project

    lane = approach(course, grade)[:12]
    left, _, right = lane[0]
    line = np.stack([left, right, lane[1, 1], lane[3, 1]])
    spans = line[1:] - line[:-1]
    xz = pts[:, None, ::2] - line[None, :-1, ::2]
    t = (xz * spans[:, ::2]).sum(2) / (spans[:, ::2] ** 2).sum(1)
    foot = line[:-1] + t.clip(0, 1)[:, :, None] * spans
    dist = np.linalg.norm(pts[:, None, ::2] - foot[:, :, ::2], axis=2)
    nearest = dist.argmin(1)
    top = np.full(len(pts), -np.inf)
    project(top, pts[:, 0], pts[:, 2], lane)
    covered = np.isfinite(top)
    weight = np.where(covered, 1, fade(1 - dist.min(1) / 1.85))
    y = np.where(covered, top, foot[np.arange(len(pts)), nearest, 1])
    level = pts[:, 1] + weight * np.maximum(0, y - 0.026 - pts[:, 1])
    # Do not raise the far edge above the existing WSP paving.
    outer = pts[:, 2] == pts[:, 2].min()
    return np.where(outer, np.minimum(level, pts[:, 1] + 0.018), level)


def turn(course, grade):
    xyz = course.part.positions()
    index = course.part.index
    neck = ribbon(xyz[index], *course.source["tieIn"])
    if not np.array_equal(neck[-1], course.grid[0]):
        raise ValueError("road tie-in no longer welded")
    ids = np.unique(index[:1278])
    if np.intersect1d(ids, np.unique(index[1278:])).size:
        raise ValueError("unexpected shared street vertex")
    xyz = xyz.copy()
    # The originally exported 139 square metre apron is made from complete
    # one-metre quads. Its last row used an obsolete hill under the square.
    join = np.unique(index[:278])
    if len(index[:278]) != 278 or np.any(xyz[join][:, ::2] % 1):
        raise ValueError("unfamiliar west junction apron")
    xyz[join, 1] = grade(xyz[join]) + 0.024
    xyz[join, 1] = meet_lane(course, xyz[join], grade)
    along = course.grid[:22]
    strips = np.concatenate((neck[:-1], along))
    s, _d = course.address(strips[:, :, 0], strips[:, :, 2])
    terrain = grade(strips)
    # Along the outer 92.5 cm of the west lane the old two-metre grid
    # starts descending to the wall. Carry the real inboard crossfall
    # forward rather than introducing a folded edge in the drain strip.
    outer = np.maximum(
        terrain[:, 0],
        terrain[:, 1] + np.clip(terrain[:, 1] - terrain[:, 2], -0.048, 0.072),
    )
    terrain[:, 0] = np.maximum(terrain[:, 0], outer)
    finish = fade((s - 5.5) / 3.3)
    transition = fade((16 - s) / 3.3)
    lift = 0.052 - 0.036 * finish
    surface = strips.copy()
    surface[:, :, 1] += transition * (terrain + lift - strips[:, :, 1])
    fields = np.unique(np.vstack((index[278:406], index[460:796])))
    atlas = {tuple(q[::2]): q[1] for q in surface.reshape(-1, 3)}
    xyz[fields, 1] = [atlas[tuple(xyz[i, ::2])] for i in fields]

    # Move the whole kerb section at once, including its 3D skirt. A
    # sample on the outside can lie on the lake floor.
    for first, last, side in [(796, 1006, 0), (1024, 1212, 8)]:
        group = np.unique(index[first:last])
        edge = along[:, side]
        centre = along[:, 4, ::2]
        axis = centre[-1] - centre[0]
        station = (edge[:, ::2] - centre[0]) @ axis
        u = (xyz[group, ::2] - centre[0]) @ axis
        rise = surface[len(neck) - 1 :, side, 1] - edge[:, 1]
        xyz[group, 1] += np.interp(u, station, rise)

    # Grates and expansion joints follow their own triangles; surveying
    # the bank under a grate a second time can detach it from the lane.
    from review_relief import tree_support

    walk = np.vstack((xyz[index[278:406]], xyz[index[460:796]]))
    for first, last, lift in [
        (406, 442, 0.006),
        (442, 460, 0.003),
        (1006, 1024, 0.006),
        (1212, 1230, 0.006),
        (1230, 1278, 0.003),
    ]:
        group = np.unique(index[first:last])
        delta = tree_support(walk, xyz[group])[0]
        missed = ~np.isfinite(delta)
        if np.any(missed):
            foot = xyz[group[missed]]
            near = surface.reshape(-1, 3)
            k = np.linalg.norm(foot[:, None, ::2] - near[None, :, ::2], axis=2).argmin(
                1
            )
            delta[missed] = strips.reshape(-1, 3)[k, 1] - near[k, 1] + lift
        xyz[group, 1] += lift - delta
    return regrade(course.source, course.part, ids, xyz[ids, 1])


def street_paving(course, parts):
    edit = next(row for row in parts if row["part"] == course.source["part"])
    mesh = graded(course.part, edit)
    return np.vstack([mesh[:406], mesh[460:796]])


def branch_support(course, grade):
    from shore_support import witnesses

    lane = approach(course, grade)
    level = witnesses(lane, 12)
    use = (level[:, :, 1] - grade(level)).max(1) > 0.057
    if not use[0]:
        raise ValueError("rebake the original lake landing")
    # The foot of the stairs lies on the oblique edge, 84% of the
    # way across. A single long edge would cross the landing *below*
    # its lip. Make it a vertex, not a vertical wall at the bottom step.
    foot = course.lake.positions()[course.lake.index[278, 1]].copy()
    a, b, c = lane[0]
    u = (c - a)[::2]
    t = (foot - a)[::2] @ u / (u @ u)
    if (
        not 0.80 < t < 0.90
        or np.linalg.norm((a + (c - a) * t - foot)[::2]) > 0.002
        or abs((a + (c - a) * t - foot)[1]) > 0.06
    ):
        raise ValueError("changed lower stair connection")
    # Offset the complete shared edge just beyond the 1 cm contact
    # lattice so neither half can round inwards away from the pavement.
    outward = np.array([u[1], 0, -u[0]]) / np.linalg.norm(u)
    lip = lane[use].copy()
    lip[:, :, 1] -= 0.019
    mask = np.all(lip[:, :, ::2] == a[::2], axis=2) | np.all(
        lip[:, :, ::2] == c[::2], axis=2
    )
    lip[mask] += outward * 0.012
    a, b, c = lip[0]
    if (
        not use[1]
        or not np.array_equal(lip[1, 0], b)
        or not np.array_equal(lip[1, 2], c)
    ):
        raise ValueError("different mouth diagonal")
    d = lip[1, 1]
    foot += outward * 0.012
    foot[1] -= 0.010  # one contact unit below the finished tread
    # Share the opposite corner of the whole bay, not the short
    # diagonal. A sliver triangle here acts as a wedge under a tyre.
    bay = np.stack([[a, b, foot], [foot, b, d], [foot, d, c]])
    result = np.concatenate([bay, lip[2:]])
    # Taper the last station under its own running grade. An abrupt
    # end would leave the rear axle on a lip with the front on soil.
    for point in [*lane[11, :2], lane[-1, 2]]:
        end = np.all(result[:, :, ::2] == point[::2], axis=2)
        if not end.any():
            raise ValueError("detached road terminal")
        result[:, :, 1][end] = grade(point[None])[0] - 0.024
    return np.rint(result * 1000).astype(int)


def support(course, parts, grade):
    from shore_support import partition, witnesses

    paved = street_paving(course, parts)
    full = np.rint(paved * 1000).astype(int)
    probe = witnesses(full, 12)
    delta = probe[:, :, 1] - 1000 * grade(probe * 0.001)
    # Seed only faces above an existing hole; no lip collider, no contact
    # where a wheel is already supported at its original road elevation.
    active = delta.max(1) > 57
    page, chunk, _ = course.recipe["verge"]["owners"][0]
    # Rounding the outside strip towards the road could expose a millimetre
    # of unsupported terrain. Leave one centimetre under the existing kerb.
    for start, count in ((278, 8), (406, 21)):
        strip = full[start : start + count * 2]
        strip[::2, :2, 2] += 12
        strip[1::2, 0, 2] += 12
    top = full[active].copy()
    top[:, :, 1] -= 19
    if not len(top) or len(top) > 160:
        raise ValueError("unexpected area of missing wheel support")
    # The oblique lane replaces part of the concrete square. A probe on
    # the centre line alone misses its landing edge at the bottom step.
    branch = branch_support(course, grade)
    data = partition({False: np.vstack((top, branch))})
    records = []
    for k, (_soil, surface) in sorted(data.items()):
        records.append((page, chunk, np.empty((0, 3, 3)), np.asarray(surface), "shore"))
    from shore_support import sample

    dense = witnesses(paved * 1000, 24)
    contact = np.concatenate([row[3] for row in records])
    final = sample(dense, lambda q: 1000 * grade(q * 0.001), contact)
    # A higher branch legitimately covers the concrete underneath.
    from shore_support import project

    upper = dense[:, :, 1].copy().ravel()
    pos = dense.reshape(-1, 3)
    project(upper, pos[:, 0], pos[:, 2], approach(course, grade) * 1000)
    worst = np.max(abs(upper.reshape(final.shape) - final))
    if worst > 74:
        raise ValueError("unsupported corner on the turned road")
    return records, {
        "peakMM": round(float(worst), 2),
        "probes": int(final.size),
        "fills": int(active.sum()),
        "approach": len(branch),
        "tiles": len(records),
        "beforeMM": int(delta.max()),
        "faces": sum(len(r[3]) for r in records),
    }
