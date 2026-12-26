# SPDX-License-Identifier: GPL-3.0-only
"""Drape a dry strip on the mounted grade and signed quay, in millimetres.

A lake wall and a paved road can be closer than a single grid interval.
Share each crest and slope knot with the surface mesh. Emit only missing
support, leaving the submerged floor and vertical faces out of the apron.
"""

import itertools
from collections import defaultdict

import numpy as np

from survey import read


def project(values, x, z, triangles):
    for a, b, c in triangles:
        u, v, r = b - a
        e, f, s = c - a
        d = u * s - r * e
        if abs(d) < 1e-7:
            continue
        i = ((x - a[0]) * s - (z - a[2]) * e) / d
        j = ((z - a[2]) * u - (x - a[0]) * r) / d
        valid = (i >= -1e-5) & (j >= -1e-5) & (i + j <= 1.00001)
        values[valid] = np.maximum(values[valid], a[1] + i[valid] * v + j[valid] * f)


def bed(capture, grade, bounds):
    table = np.memmap(capture / "active.bin", mode="r", dtype="<f4").reshape(-1, 3, 3)
    at = 0
    seen = []
    x0, z0, x1, z1 = bounds
    for _, n, k, support in read(capture / "active.json"):
        if support and k in ("roadbed-edge", "quay"):
            a = table[at : at + n]
            a = a[
                (a[:, :, 0].max(1) > x0)
                & (a[:, :, 0].min(1) < x1)
                & (a[:, :, 2].max(1) > z0)
                & (a[:, :, 2].min(1) < z1)
            ]
            if len(a):
                seen.append(a.astype(float))
        at += n
    if not seen or at != len(table):
        raise ValueError("missing installed bank contact")
    faces = np.concatenate(seen)

    def height(points):
        xyz = points.reshape(-1, 3) * 0.001
        y = grade(xyz)
        project(y, xyz[:, 0], xyz[:, 2], faces)
        return y.reshape(points.shape[:-1]) * 1000

    return height


def station_mesh(top, rail):
    """Pair different survey knots without shortcutting a lake corner.
    Endpoint ties move along the actual quay, not a tangent extension."""

    def strictly_increasing(a):
        if np.any(np.diff(a) <= 0):
            raise ValueError("new turn requires a new bank section")

    apron = rail.copy()
    # The original kerb stands 106 mm above the road survey. Tuck the
    # underlying verge just inside the vertical skirt, below the paint.
    apron[:, 1] -= 116
    apron[:, 2] += 9
    stations = apron[:, 0]
    strictly_increasing(stations)
    strictly_increasing(top[:, 0])
    a = stations - stations[0]
    u = np.clip(1 - a / 5400, 0, 1)
    l = np.clip(1 - (a[-1] - a) / 5400, 0, 1)
    shores = stations + u * (top[0, 0] - stations[0]) + l * (top[-1, 0] - stations[-1])
    strictly_increasing(shores)
    xs = np.unique(
        np.r_[stations, np.rint(np.interp(top[:, 0], shores, stations))]
    ).astype(int)
    high = np.stack(
        [np.rint(np.interp(xs, stations, b)).astype(int) for b in apron.T], axis=1
    )
    actual = np.rint(np.interp(xs, stations, shores)).astype(int)
    for n in top[:, 0]:
        ix = np.argmin(abs(actual - n))
        if abs(actual[ix] - n) > 1:
            raise ValueError("lost original quay corner")
        actual[ix] = n
    strictly_increasing(actual)
    bot = np.stack(
        [np.rint(np.interp(actual, top[:, 0], b)).astype(int) for b in top.T], axis=1
    )
    tangent = np.gradient(high[:, 2], high[:, 0])
    width = (high[:, 2] - bot[:, 2] - (high[:, 0] - bot[:, 0]) * tangent) / np.sqrt(
        1 + tangent * tangent
    )
    if min(width) < 500 or max(width) > 5000:
        raise ValueError("unsupported road to shore separation")
    return bot, high, width


def green_section(bot, high, width, heights):
    # The lip widths and easing distances are assembly parameters. Heights
    # come from the installed geometry and physical surface at each station.
    xs = bot[:, 0]
    arc = np.r_[0, np.cumsum(np.linalg.norm(np.diff(high[:, ::2], axis=0), axis=1))]
    face = np.clip(124 / width, 0.042, 0.15)
    k = np.array([0.0, 0.186, 0.49, 0.79, 1.0])
    t = face[:, None] + (1 - face[:, None]) * k[None, :]
    t = np.concatenate((np.zeros((len(xs), 1)), t), axis=1)
    rings = np.rint(
        bot[None, :, :] + t.T[:, :, None] * (high - bot)[None, :, :]
    ).astype(int)
    h = high[:, 1]

    def ceiling(values, slope, scale):
        d = abs(arc[:, None] - arc[None, :])
        trend = np.max(values[:, None] - d * slope, axis=0)
        # Normalise in distance so a sharp bend or an extra source vertex does not bias the cap.
        weights = np.exp(-d * d / (2 * scale**2)) * np.maximum(1.0, np.gradient(arc))
        weights /= weights.sum(1, keepdims=True)
        smooth = weights @ trend
        for _ in range(5):
            need = np.maximum(0, values - smooth)
            smooth += np.max(need[:, None] * np.exp(-d * d / (1.5 * scale**2)), axis=0)
        return smooth

    start = np.clip(arc / 2400, 0, 1)
    end = np.clip((arc[-1] - arc) / 5300, 0, 1)
    boundary = bot[:, 1]
    # Select contact witnesses within the interval, including rail crossings between stations.
    wv = rings[:, None, :, :]
    along = wv[:-1] + np.linspace(0.0, 1.0, 9)[None, :, None, None] * (wv[1:] - wv[:-1])
    bed = np.maximum(heights(along)[:, :, :], -5800)
    floor = bed.max(1)
    # A tile edge can pass between stations. Include the interior of every strip in its lower bound.
    for t in [0.25, 0.50, 0.75]:
        mid = heights((1 - t) * along[:, :, :-1] + t * along[:, :, 1:]).max(1)
        for j, l in [(1 - t, slice(None, -1)), (t, slice(1, None))]:
            floor[:, l] = np.maximum(floor[:, l], mid - 32 * (1 - j))
    floor[0] = np.maximum(floor[0], h - width * 1.55 - 250)
    crest = ceiling(floor[0], 0.245, 2350)
    rim, cap = rings[:2]
    rim[:, 1] = np.rint(
        np.maximum.reduce(
            [
                boundary,
                floor[0] - 10,
                boundary + (np.minimum(crest, h - 83) - boundary) * start * end,
            ]
        )
    )

    cap[:, 1] = rim[:, 1] + 12
    for i in range(2, len(bed)):
        dest = cap[:, 1] + (h - cap[:, 1]) * (1 - (1 - k[i - 1]) ** 1.2)
        desired = ceiling(np.maximum(floor[i] - 16, dest), 0.34, 960)
        rings[i, :, 1] = np.rint(
            np.minimum(h - 4, np.maximum(rings[i - 1, :, 1] + 2, desired))
        )
    # Align the landings to the metre / centimetre source boundaries before emitting either side.
    rings[1:] = np.rint(rings[1:] * 0.1).astype(int) * 10
    if not np.array_equal(rim[[0, -1]], bot[[0, -1]]) or np.any(
        np.diff(rings[:, :, 1], axis=0) < 0
    ):
        raise ValueError("unable to tie both original stone ends")
    return rings


def faces(rings):
    """Consistent, upward winding shared by the render and contact sheets."""
    for i, (outer, inner) in enumerate(itertools.pairwise(rings)):
        for j in range(len(outer) - 1):
            yield i, np.stack([outer[j], inner[j], inner[j + 1]])
            yield i, np.stack([outer[j], inner[j + 1], outer[j + 1]])


def witnesses(t, n):
    rows = (
        np.array([[i, j, n - i - j] for i in range(n + 1) for j in range(n + 1 - i)])
        / n
    )
    return np.einsum("ij,bjk->bik", rows, t)


def make_contacts(rings, wings, height):
    contact = rings.copy()
    # A centimetre contact page must support the outer edge even if the
    # ring rounds inland. Do not extend a vertical collider into the water.
    contact[0, :, 2] -= 10
    candidates = defaultdict(list)
    for band, face in faces(contact):
        candidates[band != 0].append(face)
    groups = {}
    for grass, values in candidates.items():
        probes = witnesses(np.array(values), 10)
        difference = probes[:, :, 1] - height(probes)
        groups[grass] = list(np.array(values)[difference.max(1) > 24])
    # Retain the mounted deck wherever it already supports the entire lip.
    # Stop each fill on a verified dry, intact section 0.5 m inland.
    high = contact[-1]
    along = np.gradient(high[:, 2], high[:, 0])
    tie = high.copy()
    tie[:, 2] += np.rint(500 * np.sqrt(1 + along**2)).astype(int)
    tie[:, 1] = np.rint(height(tie)).astype(int)
    samples = (
        high[:, None, :]
        + np.linspace(0, 1, 6)[None, :, None] * (tie - high)[:, None, :]
    )
    delta = samples[:, :, 1] - height(samples)
    failed = delta.max(1) > 19
    for i in np.where(failed[1:] | failed[:-1])[0]:
        groups[False].append(np.stack([high[i], tie[i], tie[i + 1]]))
        groups[False].append(np.stack([high[i], tie[i + 1], high[i + 1]]))
    for t in wings:
        if np.cross(t[1] - t[0], t[2] - t[0])[1] > 0:
            groups[True].append(t)
    return partition(groups), samples, delta


def partition(groups):
    """Cut a centimetre contact mesh to exact 32 m tile boundaries.
    Both sides interpolate the same edge before rounding once to cm."""
    tiles = defaultdict(lambda: [[], []])

    def clip(p, axis, value):
        neg = []
        pos = []
        for a, b in zip(p, p[1:] + p[:1]):
            if a[axis] <= value:
                neg.append(a)
            if a[axis] >= value:
                pos.append(a)
            if (a[axis] - value) * (b[axis] - value) < 0:
                l, r = (a, b) if a[axis] < value else (b, a)
                v = l + (r - l) * ((value - l[axis]) / (r[axis] - l[axis]))
                v[axis] = value
                neg.append(v)
                pos.append(v)
        return neg, pos

    def split(k, tri):
        rows = [list(tri * 0.1)]
        for axis in (0, 2):
            nextrows = []
            for ring in rows:
                u = [r[axis] for r in ring]
                edge = 3200 * (1 + int(min(u) // 3200))
                if max(u) > edge:
                    nextrows.extend(clip(ring, axis, edge))
                else:
                    nextrows.append(ring)
            rows = nextrows
        for p in rows:
            tx, tz = np.floor(np.mean(p, axis=0)[::2] / 3200).astype(int)
            points = np.rint(p).astype(int) * 10
            for a, b in itertools.pairwise(points):
                t = np.stack([points[0], a, b])
                area = np.cross(t[1] - t[0], t[2] - t[0])[1]
                if area > 0:
                    tiles[int(tx), int(tz)][0 if k else 1].append(t)
                elif area < -3000:
                    raise ValueError(("folded", t.tolist()))

    for k, triangles in groups.items():
        for t in triangles:
            split(k, t)
    return tiles


def sample(points, height, triangles):
    values = height(points)
    flat = points.reshape(-1, 3)
    vals = values.reshape(-1)
    x, z = flat[:, 0], flat[:, 2]
    for tri in triangles:
        i = np.flatnonzero(
            (x >= min(tri[:, 0]))
            & (x <= max(tri[:, 0]))
            & (z >= min(tri[:, 2]))
            & (z <= max(tri[:, 2]))
        )
        if not len(i):
            continue
        a, b, c = tri
        u, v, r = b - a
        e, f, s = c - a
        d = u * s - r * e
        if d >= 0:
            raise ValueError("folded contact")
        du = ((x[i] - a[0]) * s - (z[i] - a[2]) * e) / d
        dv = ((z[i] - a[2]) * u - (x[i] - a[0]) * r) / d
        take = (du >= -1e-9) & (dv >= -1e-9) & (du + dv < 1 + 1e-9)
        k = i[take]
        vals[k] = np.maximum(vals[k], (a[1] + du * v + dv * f)[take])
    return values


def certify(rings, wings, height, page, chunk, kerbs):
    groups, samples, delta = make_contacts(rings, wings, height)
    records = []
    for key in sorted(groups):
        one, two = groups[key]
        if max(len(one), len(two)) > 512:
            raise ValueError("rebalance shore tile budget")
        records.append((page, chunk, np.array(one), np.array(two), "shore"))
    patches = np.concatenate([np.array(b) for q in groups.values() for b in q if b])
    # Test on a finer lattice than the selection pass. The comparison includes
    # the contact quantisation, the prior grade and the old signed quay.
    points = witnesses(np.stack([t for _, t in faces(rings)]), 12)
    gap = points[:, :, 1] - sample(points, height, patches)
    road = sample(samples, height, patches) - samples[:, :, 1]
    # Keep the two original pavement corners shared with the adjacent
    # mesh. The 92 mm difference there is the installed road build-up.
    # Only a triangle touching that very corner may inherit its offset.
    ends = np.stack(wings)
    seam = witnesses(ends, 32)
    residual = seam[:, :, 1] - sample(seam, height, patches)
    bound = np.full(len(ends), 80.0)
    for vertex in kerbs:
        anchored = np.all(ends == vertex, axis=2).any(1)
        existing = float(height(vertex)) - vertex[1]
        if not anchored.any() or existing > 93:
            raise ValueError("unverified pavement tie")
        bound[anchored] = np.maximum(bound[anchored], existing + 0.01)
    if np.any(residual < -bound[:, None]) or residual.max() > 80:
        raise ValueError("contact diverges at bank end")
    stats = {
        "faces": len(patches),
        "tiles": len(groups),
        "bankProbes": gap.size,
        "roadProbes": road.size,
        "roadBeforeDropMM": round(float(delta.max())),
        "roadErrorMM": round(float(abs(road).max())),
        "bankErrorMM": round(float(abs(gap).max())),
        "endProbes": residual.size,
        "endErrorMM": round(float(abs(residual).max())),
        "endOnPavingOver8cm": int((residual < -80).sum()),
    }
    if max(abs(gap).max(), abs(road).max()) > 80:
        raise ValueError(f"shore exceeds 8 cm after contact packing: {stats}")
    return records, stats
