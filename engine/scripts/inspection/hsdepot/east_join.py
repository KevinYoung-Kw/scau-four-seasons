# SPDX-License-Identifier: MIT
"""Join the dual Huashan Road to the newer 10.4 m street at the No. 9 stairs.

World samples are X, north, elevation. The centre and direction are the midpoints
of the two signed lanes. The clipping plane is also used by the GLB authoring
pass. No per-frame terrain offsets, tunnels under a terrace or invisible decks.
"""

from itertools import pairwise
from math import hypot

ORIGIN = (-949.895, 292.915)
FAR = (-932.725, 282.21)
LENGTH = hypot(FAR[0] - ORIGIN[0], FAR[1] - ORIGIN[1])
DX, DZ = (FAR[0] - ORIGIN[0]) / LENGTH, (ORIGIN[1] - FAR[1]) / LENGTH
END = 12.0
PAD = -958.0
LAST = -945.76
WALL = 282.92
PAVEMENT = "c5bbae"
ROAD = "515456"
YELLOW = "efb83e"
WHITE = "d6d3c4"
TURF = "729346"


def local(x, y):
    x, z = x - ORIGIN[0], ORIGIN[1] - y
    return x * DX + z * DZ, z * DX - x * DZ


def global_point(t, d):
    return ORIGIN[0] + DX * t - DZ * d, ORIGIN[1] - DZ * t - DX * d


def ease(v):
    v = min(1, max(0, v))
    return v * v * (3 - 2 * v)


def approach(g, bed):
    """Remove the rectangular landing imprint from the approach road only.

    The opposing lane retains the original longitudinal survey. Use that as
    the crossfall reference. Keep the old field under the door and interpolate
    both sides of changed 2 m cells on the existing 50 cm subdivision.
    """
    # Read all target elevations before making a single write.
    points = {}
    for ix in range(-1918, -1874):
        for iy in range(554, 597):
            x, y = ix / 2, iy / 2
            t, d = local(x, y)
            h = g.height(x, -y)
            # The old room slab ends behind the wall at northing 282.92.
            # Keep the last interior lattice row and all original footings.
            interior = x <= LAST and y <= 282.5
            if -2.2 < t < 12 and -0.9 < d < 9.5 and y >= 282.5 and not interior:
                u, v = global_point(t, -2.4)
                lane = g.height(u, -v)
                # Fade the platform towards the new lower sidewalk, leaving
                # two full metres of usable pavement at the eastern end.
                weight = ease((t + 2.2) / 2.4) * ease((12 - t) / 2.5)
                weight *= ease((d + 0.9) / 1.0) * ease((9.5 - d) / 4.2)
                weight *= ease((y - 282.4) / 1.6)
                h += (min(h, lane) - h) * weight
            if PAD < x < LAST + 1.6 and 282 < y < 288 and not interior:
                w = ease((y - 282) / 0.91) * ease((LAST + 1.6 - x) / 1.6)
                h += w * (min(h, frontage(x) - 0.10) - h)
            points[(ix + 3200, 2304 - iy)] = h
    for (col, row), target in points.items():
        if col % 4 or row % 4:
            continue
        key = row // 4 * 1601 + col // 4
        old = g.grid[key]
        new = round(target * 100)
        if old == new:
            continue
        base = g.bed[key][1] if key in g.bed else old
        assert 0 < old - new < 95
        g.grid[key] = new
        if base == new:
            g.bed.pop(key, None)
        else:
            g.bed[key] = [key, base, new]
    for (col, row), target in points.items():
        if not col % 4 and not row % 4:
            continue
        key = row * 6401 + col
        delta = round(100 * (target - g.height(col * 0.5 - 1600, row * 0.5 - 1152)))
        if not delta:
            continue
        value = g.fine.get(key, 0) + delta
        if value:
            g.fine[key] = value
        else:
            g.fine.pop(key, None)
    assert len(g.fine) <= 50000
    bed["grid"] = sorted(g.bed.values())
    bed["refine"] = [[i, h] for i, h in sorted(g.fine.items()) if h]


def terrace_end(point, back):
    # The existing half-metre bank grid stops at x=-958. A shared station
    # here lets the street finish, including its last turf strip, terminate
    # exactly on this grid. Straight segment and linear mitre, hence affine.
    x = point(0, back)[0]
    return (PAD - x) / (point(1, back)[0] - x)


def tri(a, b, c):
    area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    if area < 0:
        return a, c, b
    return a, b, c


def taper(t):
    # Restore straight-through clearance first. Grow the median only
    # after passing the end of the shortened parking row.
    return ease((t - 5.7) / 5.15)


def frontage(x):
    return 4.41 - 0.46 * ease((x + 953.4) / (LAST + 953.4))


def interpolate(a, b, t):
    return tuple(u + (v - u) * t for u, v in zip(a, b, strict=True))


def blend(a, b, k):
    return "".join(
        f"{round(int(a[i : i + 2], 16) * (1 - k) + int(b[i : i + 2], 16) * k):02x}"
        for i in (0, 2, 4)
    )


def stalls(surfaces, start):
    """Clip each original stripe to the triangles below it. Keep a full
    walking strip along the lip, leaving the narrowing end for pedestrians.
    """
    from depot_seams import geom, stencil, xyz

    floor = [(points, stencil(points)) for points, _ in surfaces[start:]]
    for i in range(1, 12):
        x = -958.15 + i
        mark = geom.box(x - 0.02, 284.445, x + 0.02, 287.395)
        pieces = []
        area = 0.0
        for points, shape in floor:
            if not shape.intersects(mark):
                continue
            patch = shape.intersection(mark)
            if patch.area < 1e-7:
                continue
            area += patch.area
            ring = [
                (u, v, xyz((u, v), *points) + 0.013)
                for u, v in list(patch.exterior.coords)[:-1]
            ]
            for j in range(2, len(ring)):
                pieces.append((tri(ring[0], ring[j - 1], ring[j]), "e8d49a"))
        if area > mark.area - 0.00004 and x < -951.5:
            surfaces.extend(pieces)


class Approach:
    def __init__(self, edges):
        self.edges = edges

    def station(self, point, back):
        return terrace_end(point, back)

    def end_height(self, d):
        side = self.edges[int(d >= 0)]
        for a, b in pairwise(side):
            if a[0] <= d <= b[0]:
                return a[1] + (b[1] - a[1]) * (d - a[0]) / (b[0] - a[0])
        return min(side, key=lambda a: abs(a[0] - d))[1]

    def width(self, t, sign):
        edge = abs(self.edges[int(sign > 0)][0 if sign < 0 else -1][0])
        if sign < 0:
            return 5.2 + (edge - 5.2) * ease(t / END)
        # Pull a broad corner around the parking apron. At its narrowest,
        # the lane still clears a light truck by more than a metre.
        return 5.2 - 0.83 * ease(t / 4.7) + (edge - 4.37) * ease((t - 6) / 6)

    def island(self, t, sign):
        return abs(self.edges[int(sign > 0)][-1 if sign < 0 else 0][0]) * taper(t)

    def build(self, scene, point, rail):
        """Surface, skirt and contact triangles leave in the same pass."""
        surfaces = []

        def at(t, d, rise=0):
            # The native cross-section has a small skew relative to the
            # old lanes. It becomes orthogonal before the painted fork.
            start = point(0, d)
            u = t / END
            x, y = global_point(t, d)
            sx, sy = global_point(0, d)
            q = 1 - ease(t / 6)
            x += (start[0] - sx) * q
            y += (start[1] - sy) * q
            h0 = point(0, min(5.37, max(-5.37, d)))[2]
            height = h0 * (1 - u) + self.end_height(d) * u
            return x, y, height + rise

        def push(pts, colour, floor=False):
            for q in ((pts[0], pts[1], pts[2]), (pts[0], pts[2], pts[3])):
                a, b, c = tri(*q)
                area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
                if area < 1e-8:
                    continue
                surfaces.append(((a, b, c), colour))
                if floor:
                    # The downstream road is still supported on its survey
                    # lattice. Ease onto it over the last few metres.
                    bed = []
                    for x, y, h in (a, b, c):
                        t, _ = local(x, y)
                        w = ease((t - 9.3) / 2.7)
                        base = scene.ground(x, y)
                        bed.append((x, y, h + w * (base - h)))
                    scene.paving.append(tuple(bed))

        def ribbon(stations, ends, colour, floor=False):
            prev = None
            for t in stations:
                row = ends(t)
                if prev:
                    ink = colour(t) if callable(colour) else colour
                    push((prev[0], row[0], row[1], prev[1]), ink, floor)
                prev = row

        def rim(t):
            # The legacy edge stone sits 19 cm *inside* the road mesh.
            return 0.19 * ease((t - 8.4) / 3.6)

        def lip(t, sign):
            d = sign * (self.width(t, sign) + 0.17 * (1 - ease((t - 8.4) / 3.6)))
            # Low, rolled driveway by the last parking stalls. The other
            # side carries the original kerb right up to the lamp.
            drop = (
                0.072 * ease((t - 0.28) / 2.7) * ease((9.15 - t) / 2.05)
                if sign == 1
                else 0
            )
            return at(t, d, 0.09 - 0.05 * ease((t - 9) / 3) - drop)

        # Insert the last corner at its exact x coordinate, avoiding
        # a dangling paved triangle in the carriageway.
        lo, hi = 0.0, END
        for _ in range(44):
            mid = (lo + hi) / 2
            if lip(mid, 1)[0] < LAST:
                lo = mid
            else:
                hi = mid
        end = (lo + hi) * 0.5
        ts = sorted(
            [q * 0.4 for q in range(31) if abs(0.4 * q - end) > 0.065] + [5.7, end]
        )
        edge_keys = [0, 0.25, 0.5, 0.75, 1]
        for sign in (-1, 1):

            def across(t, q, sign=sign):
                inner = self.island(t, sign) + rim(t)
                return sign * (inner + (self.width(t, sign) - rim(t) - inner) * q)

            # One edge per original main-road course. The split runs
            # along the centre until the first tapered island station.
            for a, b in pairwise(edge_keys):
                ribbon(
                    ts,
                    lambda t, a=a, b=b, across=across: (
                        at(t, across(t, a)),
                        at(t, across(t, b)),
                    ),
                    lambda t: blend(ROAD, "63696c", ease((t - 1) / 10)),
                    True,
                )

            def outer(t, sign=sign):
                d = sign * (self.width(t, sign) - rim(t))
                return at(t, d), lip(t, sign)

            ribbon(ts, outer, lambda t: blend("ccc3b3", "ada18e", ease(t / END)), True)

            def edge(t, sign=sign):
                stripe = 0.22 + 0.12 * ease(t / END)
                half = 0.07 - 0.025 * ease(t / END)
                return [
                    at(
                        t,
                        sign * (self.width(t, sign) - stripe + d),
                        0.018 + 0.006 * ease(t / END),
                    )
                    for d in (-half, half)
                ]

            ribbon(ts, edge, lambda t: blend(YELLOW, WHITE, ease((t - 5) / 5)))

            # Reflective boundary of the painted nose. Both lines turn
            # into white edge stripes at the uncut downstream pavement.
            def inner(t, sign=sign):
                k = ease((t - 2) / 7)
                half = 0.0325 + 0.0125 * k
                centre = self.island(t, sign) + half + 0.295 * k
                return [
                    at(t, sign * (centre + v * half), 0.018 + 0.006 * ease(t / END))
                    for v in (-1, 1)
                ]

            ribbon(ts, inner, lambda t: blend(YELLOW, WHITE, ease((t - 5) / 5)))

        def reveal(start, end, colour):
            # Real vertical fascia. Neither a projected triangle nor a
            # second support on the through road.
            a, b = start
            c, d = end
            for p, q, r in ((a, b, d), (a, d, c)):
                if (
                    abs(p[2] - q[2]) + abs(r[2] - q[2]) > 1e-7
                    and p != q
                    and p != r
                    and q != r
                ):
                    surfaces.append(((p, q, r), colour))

        def median(t, q):
            v = taper(t)
            # At the common plane both pavements on the old WSP are
            # 156 mm below the asphalt cap (including its 40 mm kerb).
            return at(
                t,
                q * self.island(t, 1 if q >= 0 else -1),
                0.036 * v - 0.187 * ease((t - 8.4) / 3.6),
            )

        crown = [t for t in ts if t >= 5.7]
        for a, b, col in [
            (-1, -0.128, "d8d0bd"),
            (-0.128, 0.128, "a1ac78"),
            (0.128, 1, "d8d0bd"),
        ]:
            ribbon(crown, lambda t, a=a, b=b: (median(t, a), median(t, b)), col, True)
        for sign in (-1, 1):

            def inside(t, sign=sign):
                d = sign * self.island(t, sign)
                return at(t, d + sign * rim(t)), at(t, d, 0.04 * taper(t))

            ribbon(crown, inside, "ada18e", True)

            def wall(t, sign=sign, inside=inside):
                bottom = median(t, sign)
                return (inside(t)[1], bottom) if rim(t) else (inside(t)[0], bottom)

            for a, b in pairwise(crown):
                reveal(wall(a), wall(b), "9a917e")

        # Exposed end of the divider meets the existing paving below.
        def skirt(a, b):
            bottom = [(x, y, h - 0.42) for x, y, h in (a, b)]
            surfaces.append(((a, b, bottom[1]), "908879"))
            surfaces.append(((a, bottom[1], bottom[0]), "908879"))

        skirt(median(END, -1), median(END, 1))

        # North sidewalk fans in towards the original lamp line.
        def walk(t, q):
            a = lip(t, -1)
            d = self.width(t, -1) + 0.17 + (1.71 - 0.95 * ease(t / END)) * q
            x, y, _ = at(t, -d)
            initial = point(0, -5.37 - 1.71 * q, 0.09)[2] - point(0, -5.37, 0.09)[2]
            return (
                x,
                y,
                a[2] + initial * (1 - ease(t / 3.2)) - 0.19 * ease((t - 8.4) / 3.6),
            )

        for k in range(3):
            ribbon(
                ts,
                lambda t, k=k: (walk(t, k / 3), walk(t, (k + 1) / 3)),
                PAVEMENT if k != 1 else "c0b6a8",
                True,
            )

        def verge(t):
            x, y, _ = at(t, -self.width(t, -1) - 2.64 + 0.95 * ease(t / END))
            return x, y, scene.ground(x, y) + 0.021

        ribbon(ts, lambda t: (walk(t, 1), verge(t)), TURF, True)
        for a, b in pairwise(ts):
            reveal((walk(a, 0), lip(a, -1)), (walk(b, 0), lip(b, -1)), "938d81")
        skirt(walk(END, 1), walk(END, 0))

        # A continuous forecourt from the last surveyed stair to the
        # front of No. 9. Follow the kerb and retain the original wall.
        outer = rail + [lip(t, 1) for t in ts[1:] if t <= end]
        assert abs(outer[0][0] - PAD) < 0.001 and abs(outer[-1][0] - LAST) < 0.001
        assert all(b[0] > a[0] for a, b in pairwise(outer))

        def tile(edge, k):
            x, y, h = edge
            low = frontage(x)
            # Keep a near-level strip next to the entrance, with the
            # remainder dropping steadily to where the rider steps off.
            yy = WALL + (y - WALL) * k
            z = low + (h - low) * k
            if x < PAD + 1.1:
                z += (
                    (1 - ease((x - PAD) / 1.1))
                    * (low - z)
                    * (1 - ease((yy - 287.5) / (y - 287.5)))
                )
            return x, yy, z

        forecourt_start = len(surfaces)
        # Each edge between strips is emitted once per incident course.
        for k in range(9):
            for a, b in pairwise(outer):
                q = (
                    tile(a, k / 9),
                    tile(b, k / 9),
                    tile(b, (k + 1) / 9),
                    tile(a, (k + 1) / 9),
                )
                push(q, PAVEMENT if k % 3 else "cec4b3", True)
        stalls(surfaces, forecourt_start)

        # The last stall widens into a corner, then follows the curb
        # again until the two old pavements have resumed.
        def sidewalk(t):
            a = lip(t, 1)
            u = (t - end) / (END - end)
            x = (1 - u) * LAST + u * global_point(END, self.width(END, 1) + 0.94)[0]
            y = (1 - u) * WALL + u * global_point(END, self.width(END, 1) + 0.94)[1]
            return (
                x,
                y,
                a[2] + (frontage(LAST) - lip(end, 1)[2]) * (1 - u) - 0.197 * ease(u),
            )

        def shoulder(t):
            x, y, h = lip(t, 1)
            return x, y, h - 0.193 * ease((t - end) / (END - end))

        tail = [t for t in ts if t >= end]
        for k in range(9):

            def course(t, k=k):
                a, b = shoulder(t), sidewalk(t)
                return interpolate(a, b, k / 9), interpolate(a, b, (k + 1) / 9)

            ribbon(tail, course, PAVEMENT if k % 3 != 2 else "cec4b3", True)
        skirt(shoulder(END), sidewalk(END))
        for a, b in pairwise(tail):
            reveal((lip(a, 1), shoulder(a)), (lip(b, 1), shoulder(b)), "938d81")
            skirt(sidewalk(a), sidewalk(b))
        return surfaces
