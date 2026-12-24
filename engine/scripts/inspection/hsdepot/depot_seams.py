# SPDX-License-Identifier: MIT
"""Authoring only. Carve one foreground in the lower court and snap the shoulders."""

from itertools import pairwise

import numpy as np
import shapely as geom
from huashan_bank import (
    ASPHALT,
    AXIS,
    HALF,
    LENGTH,
    MOUTH,
    START,
    TURF,
    VERGE,
    lane_height,
    offset,
)


def tri(a, b, c):
    if (b[0] - a[0]) * (c[1] - a[1]) < (b[1] - a[1]) * (c[0] - a[0]):
        b, c = c, b
    return a, b, c


def stencil(points):
    return geom.Polygon([(x, y) for x, y, _ in points])


def xyz(point, a, b, c):
    x, y = point
    ux, uy = b[0] - a[0], b[1] - a[1]
    vx, vy = c[0] - a[0], c[1] - a[1]
    den = ux * vy - uy * vx
    u = ((x - a[0]) * vy - (y - a[1]) * vx) / den
    v = ((y - a[1]) * ux - (x - a[0]) * uy) / den
    return a[2] + (b[2] - a[2]) * u + (c[2] - a[2]) * v


class Junction:
    def __init__(self):
        self.plates = []
        self.sweep = []
        self.strip = None

    def margin(self, scene, points):
        """Subtract the driveway from the apron; render and support the same cut."""
        if self.strip is None:
            sides = [[], []]
            for row in AXIS:
                for side, sign in zip(sides, (-1, 1)):
                    x, y = offset(row, HALF * sign)
                    side.append((x, y, scene.ground(x, y) + lane_height(row[0])))
                if row[4] >= START + LENGTH - 5.18:
                    break
            outline = sides[0] + sides[1][::-1]
            self.strip = stencil(outline)
            assert self.strip.is_valid
            geom.prepare(self.strip)
            self.seams = Snap([outline], 0.15)
        for b, c in pairwise(points[1:]):
            face = tri(points[0], b, c)
            yield from trim(self.strip, self.seams, face)

    def base(self, points, colour):
        for b, c in pairwise(points[1:]):
            plate = tri(points[0], b, c)
            if stencil(plate).area > 1e-10:
                self.plates.append((plate, colour))

    def lane(self, points):
        if max(p[0] for p in points) > -979:
            self.sweep.append(points)

    def edges(self, east, west, road):
        # The street and the bank share an oriented edge, including the
        # channel under the turn. Extend the existing path, not the road,
        # onto the old triangular shoulder. The outer lip meets the last
        # complete raised sidewalk slab at the southeast corner.
        kerb = []
        x0, y0, h0 = east[0]
        for i, p in enumerate(east):
            a = i / (len(east) - 1)
            x1, y1, h1 = road(MOUTH[0], 1.88)
            kerb.append(
                (
                    (1 - a) * (x0 + 0.09) + a * x1,
                    (1 - a) * (y0 - 0.09) + a * y1,
                    h0 + (h1 - h0) * (1 - (1 - a) ** 1.45),
                )
            )
        for j in range(len(east) - 1):
            a, b, c, d = east[j], kerb[j], kerb[j + 1], east[j + 1]
            self.lane([a, b, c, d])
            yield tri(a, b, c), "c5bbae"
            yield tri(a, c, d), "c5bbae"
        # Carry the paved edge over the triangular space between the
        # independently modelled street and the top half-metre lawn.
        x, y, z = road(MOUTH[0], VERGE)
        lip = (x, y, z - 0.116 + 0.021)
        last = (kerb[0][0], 295.0, kerb[0][2] - 0.027)
        fan = kerb + [lip, last]
        for a, b in pairwise(fan[:-1]):
            t = tri(a, b, last)
            if stencil(t).area > 1e-8:
                self.lane(t)
                yield t, TURF
        # Both MAIN strips have now contributed their exact outer faces,
        # including the mitre. Extrapolating the first leaves a wedge here.
        assert west and east[-1] == road(MOUTH[0], 0) and west[-1] == road(MOUTH[1], 0)
        yield from self.trim()

    def trim(self):
        masks = [stencil(q) for q in self.sweep]
        mask = geom.union_all(masks, grid_size=1e-7)
        geom.prepare(mask)
        snap = Snap(self.sweep, 0.47)
        for face, col in self.plates:
            for clipped in trim(mask, snap, face):
                tint = col
                if col == ASPHALT:
                    # The former blind continuation is no longer an entrance.
                    tint = "b7b2a5" if sum(p[1] for p in clipped) > 900 else TURF
                yield clipped, tint


class Snap:
    """All neighbouring cuts at one plan coordinate share one height."""

    def __init__(self, contours, fade):
        edges = np.array([(a, b) for q in contours for a, b in pairwise([*q, q[0]])])
        self.lo = edges[:, 0]
        self.delta = edges[:, 1] - self.lo
        self.inv = 1 / np.maximum(1e-10, (self.delta[:, :2] ** 2).sum(axis=1))
        self.fade = fade
        self.cache = {}

    def __call__(self, x, y, h):
        key = round(float(x), 6), round(float(y), 6)
        if key not in self.cache:
            a = (
                (x - self.lo[:, 0]) * self.delta[:, 0]
                + (y - self.lo[:, 1]) * self.delta[:, 1]
            ) * self.inv
            q = self.lo + self.delta * np.clip(a, 0, 1)[:, None]
            dist = (x - q[:, 0]) ** 2 + (y - q[:, 1]) ** 2
            j = dist.argmin()
            w = max(0, 1 - dist[j] ** 0.5 / self.fade)
            self.cache[key] = (float(x), float(y), float(h + w * (q[j, 2] - h)))
        return self.cache[key]


def trim(mask, snap, pts):
    org = stencil(pts)
    if org.area < 1e-8 or geom.contains(mask, org):
        return
    if geom.intersects(org, mask):
        rem = geom.difference(org, mask, grid_size=1e-7)
        tiles = geom.get_parts(geom.constrained_delaunay_triangles(rem))
    else:
        tiles = [org]
    for f in tiles:
        if f.area >= 1e-8:
            yield tri(
                *(snap(x, y, xyz((x, y), *pts)) for x, y in f.exterior.coords[:3])
            )
