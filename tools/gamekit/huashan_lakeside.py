# SPDX-License-Identifier: MIT
"""Lake-facing basement courts of blocks 9–12. Coordinates in metres ENU."""

import math
import struct
from itertools import pairwise
from random import Random

import huashan_bank as bank
import huashan_basement as basement
import huashan_south_gallery as south_gallery
from huashan_finish import PAVERS
from huashan_streets import LEVEL, SHORE, SHORE_WIDTH, projection
from road_mesh import joins

# Work from the actual mitres of the lake road, not an approximation of
# its centre line. The two meshes share the same height along every edge.
EDGE = [
    (x + 0.5 * SHORE_WIDTH * u, y + 0.5 * SHORE_WIDTH * v, h)
    for (x, y), (u, v), h in zip(SHORE, joins(SHORE, SHORE_WIDTH), LEVEL)
]
TILE = "c9afa4"
WALL = "af6356"
TRIM = "e3dfd2"
LOW = -0.85
HIGH = 5.71
STAIR = -1026
TOP = -1012
CY = 320.6
LIFT = 0.10

# The lower landing is the continuation of the charging court. Derive
# the height at the head from the road and leave a full paved apron there.
FOOT, END = -1024, -1008
# Looking downhill, north is on the right. Keep 1.50 m clear between
# cheek walls; only the 2.00 m structural cut replaces the grass.
CENTRE, CLEAR, CHEEK = 355.5, 1.50, 0.25
LEFT, RIGHT = CENTRE - CLEAR / 2 - CHEEK, CENTRE + CLEAR / 2 + CHEEK
BASE = basement.CHARGING_BED + LIFT
RUNS = (12, 12, 12, 13)
RISE, GOING = 0.15, 0.26
REST = (END - FOOT - GOING * sum(RUNS)) / (len(RUNS) - 1)
HEAD = BASE + RISE * sum(RUNS)
WALK_TREE = (-1006.45, 357.33)
PIT_TREES = {
    4605: (-1027.23, 352.20),
    8632: (-1028.35, 358.32),
    4606: (-1005.64, 344.13),
    4604: (-1031.17, 352.38),
    12143: (-1034.34, 358.53),
    4555: (-1043.87, 358.91),
    479: (-1046.15, 351.74),
    4554: (-1050.24, 365.04),
}
# Narrow planting beds beside the stair return, in the setback along
# No. 12 and at the two ends by the lake. Half widths stay off both aisles.
BEDS = (
    (-1025.15, 348.86, 2.14, 6.84),
    (-1025.17, 361.10, 2.18, 6.30),
    (-1037.20, 363.55, 6.48, 1.92),
    (-1052.18, 341.65, 2.35, 2.84),
    (-1075.20, 364.72, 3.2, 1.57),
)


def stair_route(line):
    # The original southern end point is behind two round tree wells.
    # Turn through the gap between them and approach the landing square.
    route = [(x, -CENTRE) for x in (-1002, END, FOOT, -1029.06)]
    route.append((-1029.06, -345.5))
    return [
        line[0],
        *(route if line[0][0] > line[-1][0] else reversed(route)),
        line[-1],
    ]


def flights():
    x, h = FOOT, BASE
    for i, count in enumerate(RUNS):
        end = x + count * GOING
        top = h + count * RISE
        landing = REST if i + 1 < len(RUNS) else 0
        yield x, end, h, top, count, landing
        x, h = end + landing, top


def stair_grade(x):
    for start, end, low, high, _, rest in flights():
        if x <= end + rest:
            return mix(low, high, (x - start) / (end - start))
    return HEAD


def mix(a, b, f):
    return a + (b - a) * max(0, min(1, f))


def edge(y):
    for (x0, y0, h0), (x1, y1, h1) in pairwise(EDGE):
        if y >= y1:
            f = (y - y0) / (y1 - y0)
            return mix(x0, x1, f), mix(h0, h1, f)
    return EDGE[-1][0], EDGE[-1][2]


def near(x, y):
    return min(
        (distance, LEVEL[i] + t * (LEVEL[i + 1] - LEVEL[i]))
        for i, (a, b) in enumerate(pairwise(SHORE))
        for distance, t in [projection((x, y), a, b)]
    )


def inside(x, y):
    if FOOT <= x < END and 341 <= y < 365:
        return True
    if not (-1092 < x < -1011 and 278.27 <= y < 365):
        return False
    if x < edge(y)[0] - 0.6:
        return False
    if y < 303:
        return x < -1016
    if y < 340:
        return x < -1011.9
    return x < -1020


def retire(name, chunks, indices):
    if name not in ("hscourts", "hslane"):
        return indices
    points = [(x, -z) for x, h, z in struct.iter_unpack("<3f", chunks[0])]
    out = bytearray()
    for i, tri in enumerate(struct.iter_unpack("<3H", indices)):
        a, b, c = [points[j] for j in tri]
        if not inside((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3):
            out.extend(indices[i * 6 : i * 6 + 6])
    return out


def target(x, y, old):
    d, road = near(x, y)
    if d < 4.1:
        return road
    if y < 304:
        # Clip 4. A shallow return off the lake and a level running lane to
        # the parcel bay. Only the tiled apron rises to the locker fronts.
        flat = mix(-0.42, 0.15, (x + 1040) / 12)
        apron = mix(flat, bank.bed(max(-1032, x), max(284, y)), (x + 1034) / 12)
        h = mix(flat, apron, (290 - y) / 2)
        if x > -1033:
            h = mix(h, 0.84, (284 - y) / 4)
        h = mix(old, h, (y - 275) / 5)
    elif y < 338:
        # The numbered floors and the lower court have separate datums.
        # The upper gallery is only reached at the far end of the court.
        h = mix(-0.36, LOW, (y - 304) / 12)
        h = mix(h, -1.65, (y - 325) / 8)
        h = mix(h, HIGH, (x - STAIR) / (TOP - STAIR))
        if STAIR <= x <= TOP and 316 <= y <= 326:
            h = LOW + (HIGH - LOW) * (x - STAIR) / (TOP - STAIR)
            # Keep interpolated terrain under the two horizontal landings.
            if 318 <= y <= 324:
                h -= 0.32 * min(1, (x - STAIR) / 2, (TOP - x) / 2)
        if x > STAIR:
            h = mix(old, h, (y - 302) / 4)
            h = mix(h, old, (x - TOP + 1) / 2)
    elif y >= 365 and x < FOOT:
        level, weight = basement.grade_at(x, y)
        return mix(old, level, weight)
    else:
        # Clip 2. The entire charging platform bears on one slab.
        h = mix(basement.CHARGING_BED, old, (x - FOOT) / 6)
        if y < 342:
            h = mix(mix(-1.65, HIGH, (x - STAIR) / (TOP - STAIR)), h, (y - 336) / 6)
        if x >= FOOT and y > 338:
            # Roll the bank into the shorter return along No. 12. Do not
            # join a half-height landing to the original crest at y=360.
            shoulder = min(1, (y - 338) / 3)
            shape = stair_grade(x) - LIFT
            if FOOT < x < END:
                shape -= 0.16 * min(1, (x - FOOT) / 1.5, (END - x) / 1.5)
            bank_h = mix(BASE, HEAD, (x - FOOT) / (END - FOOT)) - LIFT
            shape = mix(shape, bank_h, (abs(y - CENTRE) - 1) / 2.5)
            t = max(0, min(1, (y - 358) / 8))
            wall_h = mix(BASE, HEAD, (x - FOOT) / 12) - LIFT
            shape = mix(shape, wall_h, t * t * (3 - 2 * t))
            h = mix(h, shape, shoulder * min(1, (-1004 - x) / 4))
    return mix(road, h, (d - 4.1) / 5)


def grade(g, writes):
    # Erase residual sub-cell offsets under the old ramp before fitting
    # the common two-metre bed. The flat courts need no detail offsets.
    for j in range(556, 735):
        y = j * 0.5
        left = edge(y)[0] - 1
        right = -1016 if y < 304 else (-1012 if y < 338 else -1018)
        if 338 < y:
            right = -1006
        if y >= 365:
            left = -1024
        for k in range(math.ceil(left * 2), right * 2 + 1):
            x = k * 0.5
            i = (2304 - j) * 6401 + 3200 + k
            g.fine.pop(i, None)
            writes.pop(i, None)
            if (j % 4 or k % 4) and not (
                x >= -1024
                and 282 <= y <= 290
                or y == 365
                or FOOT <= x <= END
                and abs(y - CENTRE) <= 4
            ):
                continue
            old = g.height(x, -y)
            h = target(x, y, old)
            writes[i] = (1, round((h - old) * 100))


def quad(s, q, color, floor=True):
    s.mesh(q, [(0, 1, 2), (0, 2, 3)], color)
    if floor:
        s.paving.extend(((q[0], q[1], q[2]), (q[0], q[2], q[3])))


def surface(s, lo, hi, right, color):
    ys = sorted(
        {
            lo,
            hi,
            *[y for x, y, h in EDGE if lo < y < hi],
            *[y for y in (LEFT, RIGHT) if lo < y < hi and color is north],
            *[float(y) for y in range(math.ceil(lo), math.ceil(hi)) if lo < y < hi],
        }
    )

    def z(x, y):
        start, h = edge(y)
        lift = mix(LIFT, bank.PAVING, (x + 1018) / 2) if y < 302 else LIFT
        return mix(h + 0.102, s.ground(x, y) + lift, (x - start) / 1.2)

    for a, b in pairwise(ys):
        start, finish = edge(a)[0], edge(b)[0]
        first = math.floor(max(start, finish) + 0.15) + 1
        # Subdivide the varying edge independently of the fixed grid.
        rows = []
        for l, y in [(start, a), (finish, b)]:
            xx = [l, (l + first) / 2, *range(first, right + 1)]
            rows.append([(x, y, z(x, y)) for x in xx])
        for (p, q), (t, r) in zip(pairwise(rows[0]), pairwise(rows[1])):
            x = (q[0] + t[0]) / 2
            col = color(x, (a + b) / 2)
            if col:
                quad(s, [p, q, r, t], col, col != bank.TURF)


def plaza(x, y):
    if y < 282 and x < -1033:
        return bank.TURF
    if 289.43 <= y < 295.11:
        return bank.ASPHALT
    return PAVERS


def court(x, y):
    if x >= STAIR and 318 <= y < 323:
        return None
    if x >= STAIR:
        return bank.TURF
    if 316 <= y < 328:
        return TILE
    return PAVERS


def north(x, y):
    if x >= FOOT and LEFT <= y < RIGHT:
        return None
    if x >= FOOT:
        return bank.TURF
    # Wide bands across the square, with small red/cream mosaic at
    # either end. The full north side is paved up to No. 12.
    if x < edge(y)[0] + 1.32:
        return PAVERS
    if -1044 <= x < -1030 and 342 <= y < 364:
        return "a7a8a4" if math.floor(x / 2) % 2 == 0 else PAVERS
    return TILE


def wall(s, x, y, width, depth, bottom, top, color=WALL):
    p = (x, y, (bottom + top) * 0.5)
    size = (width, depth, top - bottom)
    s.box(p, size, color)
    s.barriers.append((p, size, 0))


def gallery(s, x0, x1, y, sign, base):
    # Infill exposed foundations, with a tiled plinth and pier spacing
    # matching the upper window bays. Keep frames on the outside face.
    w = x1 - x0
    mid = (x0 + x1) / 2
    wall(s, mid, y - sign * 0.15, w, 0.30, base - 0.8, 5.8)
    s.box((mid, y + 0.016 * sign, base + 0.23), (w, 0.046, 0.46), "786962")
    charging = y == 340
    split = (base + 5.82) / 2 if charging else 3.35
    for top in (split, 5.55):
        s.box((mid, y + sign * 0.065, top), (w, 0.14, 0.18), TRIM)
        s.box((mid, y + sign * 0.14, top), (w, 0.018, 0.042), "869f95")
    count = round(w / 3.96)
    for j in range(count):
        x = x0 + (j + 0.5) * w / count
        s.box(
            (x - w / count * 0.5 + 0.12, y + 0.047 * sign, (5.6 + base) / 2),
            (0.215, 0.135, 5.6 - base),
            TRIM,
        )
        # Leave solid masonry where the bank reaches the last sill.
        if charging and x > -1024:
            pass
        elif charging and x < -1038:
            # The wall chargers sit on solid brick, below the first slab.
            s.box((x, y + 0.024, base + 0.22), (3.4, 0.055, 0.44), "987a69")
        elif j % 3 == 1 and base > -1.5:
            s.box((x, y + 0.026 * sign, base + 1.14), (1.74, 0.08, 2.28), "534640")
            for dx in (-0.388, 0.388):
                s.box(
                    (x + dx, y + sign * 0.083, base + 1.09),
                    (0.758, 0.046, 2.18),
                    "978473",
                )
                s.box(
                    (x + dx * 0.23, y + 0.13 * sign, base + 1.07),
                    (0.031, 0.09, 0.235),
                    "47464a",
                )
        else:
            s.box((x, y + 0.04 * sign, base + 1.85), (2.48, 0.095, 1.53), TRIM)
            s.box((x, y + 0.10 * sign, base + 1.85), (2.35, 0.05, 1.406), "44565d")
            for u in (-0.78, 0, 0.78):
                s.box(
                    (x + u, y + 0.138 * sign, base + 1.85), (0.047, 0.053, 1.405), TRIM
                )
            s.box((x, y + 0.14 * sign, base + 2.15), (2.38, 0.05, 0.044), TRIM)
        centre, height = (3.97, 1.57) if charging else (4.53, 0.77)
        s.box((x, y + 0.03 * sign, centre), (2.44, 0.09, height + 0.129), TRIM)
        s.box((x, y + 0.097 * sign, centre), (2.32, 0.061, height), "43555d")
        if charging:
            s.box((x, y + 0.14, centre + 0.37), (2.32, 0.044, 0.054), TRIM)
            s.box((x, y + 0.10, centre - 0.863), (2.55, 0.29, 0.069), TRIM)
        for dx in (-0.58, 0, 0.58):
            s.box((x + dx, y + 0.14 * sign, centre), (0.04, 0.04, height), TRIM)


def stairs(s):
    # Three runs and two landings at the upper end only. The stair head
    # and foot share their support triangles with the walkable floors.
    count = 12
    run = (TOP - STAIR - 2) / 36
    rise = (HIGH - LOW) / 36
    # The original upper hall has a small lip at its western boundary.
    q = [
        (TOP, 318, HIGH + LIFT),
        (TOP + 0.55, 318, 5.82),
        (TOP + 0.55, 323, 5.82),
        (TOP, 323, HIGH + LIFT),
    ]
    quad(s, q, PAVERS)
    for j in range(3):
        a = STAIR + j * (count * run + 1)
        h = LOW + LIFT + j * count * rise
        for i in range(count + int(j < 2)):
            x = a + i * run
            w = run if i < count else 1
            z = h + min(i + 1, count) * rise
            s.box((x + w / 2, 320.5, z - 0.39), (w, 5, 0.78), "b9afa1")
            s.box((x + 0.029, 320.5, z + 0.003), (0.052, 4.96, 0.006), "e6dac7")
            q = [(x, 318, z), (x + w, 318, z), (x + w, 323, z), (x, 323, z)]
            s.steps.extend(((q[0], q[1], q[2]), (q[0], q[2], q[3])))
        for y in (318.07, 322.93):
            b = a + count * run
            for u, v, z1, z2 in [
                (a, b, h, h + count * rise),
                (b, b + 1, h + count * rise, h + count * rise),
            ][: 2 if j < 2 else 1]:
                s.beam((u, y, z1 + 0.12), (v, y, z2 + 0.12), 0.14, 0.29, TRIM)
                s.beam((u, y, z1 + 0.96), (v, y, z2 + 0.96), 0.048, 0.05, "747978")
                for k in range(math.ceil(v - u)):
                    t = k / math.ceil(v - u)
                    s.box(
                        (mix(u, v, t), y, mix(z1, z2, t) + 0.58),
                        (0.046, 0.047, 0.8),
                        "747978",
                    )


def build(s):
    for lo, hi in pairwise((279, 289.43, 295.11, 301)):
        surface(s, lo, hi, -1016, plaza)
    surface(s, 301, 313.3, -1035, plaza)
    surface(s, 313.3, 329, TOP, court)
    surface(s, 329, 340, -1049, plaza)
    surface(s, 340, 365, END, north)
    # Carry the small square tile and walking surface under the north
    # eave to the columns. The original narrow drain lies below the slab.
    # The last bays turn along the curved parking strip (see north_return).
    for x in range(-1075, WALL_X):
        p, q, r, t = [
            (u, y, s.ground(u, y) + LIFT)
            for u, y in ((x, 365), (x + 1, 365), (x + 1, 367), (x, 367))
        ]
        quad(s, [p, q, r, t], north(x + 0.5, 366), x < FOOT)
    south_gallery.build(s)
    # Bases go below the lowest adjoining vertex, including the returns.
    wall(s, -1032.39, 276.29, 0.42, 13.45, -0.8, 3.95)
    wall(s, -1035.39, 307.51, 0.42, 13.73, -1.15, 0.165, "897671")
    wall(s, -1049.55, 334.31, 0.43, 11.48, -2.4, -1.67, "897671")
    gallery(s, -1035.60, -1013.3, 313.31, 1, -0.75)
    gallery(s, -1049.77, -1013.3, 328.54, -1, -1.19)
    gallery(s, -1049.77, -1021, 340.0, 1, BASE)
    # The old slope used to cover the last two bays. Finish the exposed
    # plinth and keep the high window line above the planted bank.
    wall(s, -1014.55, 340.01, 12.9, 0.28, -1.35, 5.73)
    s.box((-1014.6, 340.186, (BASE + 5.82) / 2), (12.8, 0.142, 0.18), TRIM)
    for x in (-1019.1, -1015.3, -1011.5):
        s.box((x - 1.76, 340.19, 2.61), (0.2, 0.128, 6.09), TRIM)
        if x > -1014:
            continue
        s.box((x, 340.18, 3.97), (2.47, 0.086, 1.699), TRIM)
        s.box((x, 340.242, 3.97), (2.34, 0.044, 1.57), "43555d")
        s.box((x, 340.273, 4.34), (2.34, 0.038, 0.054), TRIM)
        for dx in (-0.58, 0, 0.58):
            s.box((x + dx, 340.273, 3.97), (0.045, 0.035, 1.57), TRIM)
    s.box((-1014.55, 340.186, 5.55), (12.9, 0.142, 0.18), TRIM)
    stairs(s)
    charging_stair(s)


def walk_edge():
    """Use the actual curved back of the sidewalk as the landing boundary."""
    from huashan_streets import PARK_START, WALK, sections

    rows, _ = sections()
    last = next(i for i, r in enumerate(rows) if r.distance >= PARK_START)
    return [r.xy(r.half + WALK) for r in rows[: last + 1]]


def walk_x(y):
    edge = walk_edge()
    for (a, b), (c, d) in pairwise(edge):
        if y <= d:
            return mix(a, c, (y - b) / (d - b))
    return edge[-1][0]


def landing_height(s, x, y):
    end = walk_x(y)
    return mix(HEAD, s.ground(end, y) + 0.206, (x - END) / (end - END))


WALL_X = -1015  # just inside the east end wall of No. 12
SOUTH_EDGE = 342


def fascia(s, a, b):
    """Join the slab to the bank, including its exposed corners."""
    vertices = [a, b, (*b[:2], b[2] - 0.55), (*a[:2], a[2] - 0.55)]
    s.mesh(vertices, [(0, 1, 2, 3), (3, 2, 1, 0)], "9b9288")


def parking_join(s):
    """Split the surveyed rear edge exactly where it crosses the landing."""
    from huashan_streets import parking_edge

    edge = list(parking_edge(s))
    i = next(i for i, p in enumerate(edge) if p[0] <= END)
    a, b = edge[i - 1], edge[i]
    t = (END - a[0]) / (b[0] - a[0])
    crossing = (END, mix(a[1], b[1], t), mix(a[2], b[2], t))
    return [*edge[:i], crossing], [crossing, *edge[i:]]


def north_return(s, corner):
    # Up to the intersection, fill only the wedge BETWEEN the skewed
    # parking bays and the straight stair apron. Share the slab vertices
    # with the floor colliders, wall and rail instead of overlapping decks.
    inside, outside = parking_join(s)
    _, y0, z0 = corner
    _, y1, z1 = outside[0]
    rim = [corner]
    for a, b in pairwise(inside):
        p = rim[-1]
        q = END, b[1], mix(z0, z1, (b[1] - y0) / (y1 - y0))
        if b[0] > END:
            quad(s, [p, a, b, q], PAVERS)
        else:
            s.mesh([p, a, b], [(0, 1, 2)], PAVERS)
            s.paving.append((p, a, b))
        rim.append(q)
    rim.extend(outside[1:])
    for a, b in pairwise(rim):
        fascia(s, a, b)

    # After the crossing the pavement overhangs the previous rectangular
    # cut. Sweep the lawn from the wall to the same curve. The first row
    # matches the metre grid below, the last one meets the mosaic terrace.
    before = None
    for x, y, z in [(END, 365, HEAD + LIFT), *outside]:
        row = []
        for j in range(END - WALL_X + 1):
            u = mix(WALL_X, x, j / (END - WALL_X))
            h = s.ground(u, y) + LIFT
            if j == END - WALL_X and y > 365:
                h = z - LIFT
            row.append((u, y, h))
        if before:
            for (p, q), (t, r) in zip(pairwise(before), pairwise(row)):
                quad(s, [p, q, r, t], bank.TURF, False)
        before = row
    return [corner, *outside]


def guard(s, path):
    """Continuous handrails and matching narrow oriented collision boxes."""
    steel = "858882"
    for a, b in pairwise(path):
        length = math.dist(a[:2], b[:2])
        yaw = math.atan2(b[1] - a[1], b[0] - a[0])
        for dz in (0.27, 0.54, 0.99):
            s.beam((*a[:2], a[2] + dz), (*b[:2], b[2] + dz), 0.046, 0.042, "bdc2c1")
        mid = tuple((u + v) / 2 for u, v in zip(a, b))
        s.barriers.append(((*mid[:2], mid[2] + 0.5), (length, 0.096, 1.0), yaw))
        posts = math.ceil(length / 1.42)
        # The flight already carries a terminal post at each stair cheek.
        for k in range(1, posts + 1):
            x, y, z = (mix(u, v, k / posts) for u, v in zip(a, b))
            s.cylinder((x, y, z + 0.49), 0.028, 1.04, steel, 10)


def upper_apron(s):
    from huashan_streets import PARK_START, PARK_WIDTH, WALK, sections

    ys = sorted({SOUTH_EDGE, 343, 344, LEFT, RIGHT,
                 *(y for x, y in walk_edge() if y > SOUTH_EDGE)})
    rows = []
    # Close the apron along the skewed first cross section of the bike
    # strip. A rectangular last row would overlap it at the tree pit.
    join = next(r for r in sections()[0] if r.distance >= PARK_START)
    for y in ys[:-1]:
        end = walk_x(y)
        # Match all four courses on the parking side. Even a short chord
        # across the changing crossfall leaves a slit along this boundary.
        xs = [END, *(mix(END + 2, end, k / 4) for k in range(5))]
        rows.append([(x, y, landing_height(s, x, y)) for x in xs])
    rim = [join.xy(join.half + WALK + PARK_WIDTH * k / 4) for k in range(4, -1, -1)]
    rows.append(
        [(END, ys[-1], HEAD), *((x, y, s.ground(x, y) + 0.206) for x, y in rim)]
    )
    for lo, hi in pairwise(rows):
        for (p, q), (t, r) in zip(pairwise(lo), pairwise(hi)):
            quad(s, [p, q, r, t], PAVERS)
    # Ease the kiosk forecourt up to the back of the walk. Its paving
    # is lower than the kerb, so join the edges in 3D, not only in plan.
    previous = lawn = None
    for y in sorted(
        {
            338.0,
            339.0,
            340.0,
            341.0,
            SOUTH_EDGE,
            *(v for u, v in walk_edge() if 338 < v < SOUTH_EDGE),
        }
    ):
        x = walk_x(y)
        w = -1000.54 - max(0.0, y - 340) * 0.90
        h = mix(s.ground(w, y) + 0.093, landing_height(s, w, y), (y - 338) / 4)
        west, east = (w, y, h), (x, y, landing_height(s, x, y))
        # The old turf was lowered on both sides of the stair. Close the
        # south return all the way to the wall and the kiosk forecourt.
        next_lawn = []
        for j in range(9):
            u = mix(END, w, j / 8)
            height = s.ground(u, y) + LIFT
            if j:
                height = min(height, landing_height(s, u, SOUTH_EDGE) - 0.055)
            if j == 8:
                height = h - LIFT
            next_lawn.append((u, y, height))
        if previous:
            quad(s, [*previous, east, west], PAVERS)
            fascia(s, previous[0], west)
            for (p, q), (t, r) in zip(pairwise(lawn), pairwise(next_lawn)):
                quad(s, [p, q, r, t], bank.TURF, False)
        lawn = next_lawn
        previous = west, east
    # Close all exposed edges. No skirts across the stair opening.
    for a, b in [
        *pairwise(rows[0]),
        *[
            (u[0], v[0])
            for u, v in pairwise(rows)
            if v[0][1] <= LEFT or u[0][1] >= RIGHT
        ],
    ]:
        fascia(s, a, b)

    rim = north_return(s, rows[-1][0])
    x = END + 0.055
    turn = SOUTH_EDGE + 0.08
    guard(s, [(END, LEFT + CHEEK / 2, HEAD), (x, turn, HEAD),
              (west[0], turn, landing_height(s, west[0], turn))])
    # The long straight edge needs no extra posts at the short infill
    # joints. From the tangent on, follow the curved rear of the parking.
    posts = [rim[0], *rim[1:-1:2], rim[-1]]
    guard(s, [(END, RIGHT - CHEEK / 2, HEAD),
              *((u + 0.055, y, h) for u, y, h in posts)])


def planting(s):
    rng = Random(1112)
    for x, y, w, d in BEDS:
        s.box((x, y, BASE + 0.047), (w - 0.16, d - 0.16, 0.128), "708f47")
        s.barriers.append(((x, y, BASE + 0.12), (w, d, 0.27), 0))
        for sign in (-1, 1):
            for lo, hi in [
                (
                    (x - w / 2, y + sign * (d - 0.12) / 2),
                    (x + w / 2, y + sign * (d - 0.12) / 2),
                ),
                (
                    (x + sign * (w - 0.12) / 2, y - d / 2 + 0.12),
                    (x + sign * (w - 0.12) / 2, y + d / 2 - 0.12),
                ),
            ]:
                for h, width, thick, color in (
                    (0.079, 0.12, 0.19, "bc947f"),
                    (0.187, 0.136, 0.034, "ebd9c6"),
                ):
                    s.beam((*lo, BASE + h), (*hi, BASE + h), width, thick, color)
        # Low evergreen leaves and a few woody sprays, below the sightline.
        for i in range(round(w * d * 9)):
            a = x + rng.uniform(-w / 2 + 0.26, w / 2 - 0.26)
            b = y + rng.uniform(-d / 2 + 0.26, d / 2 - 0.26)
            turn = rng.uniform(0, math.tau)
            for j in range(5):
                u, v = math.cos(turn + j * 1.257), math.sin(turn + j * 1.257)
                length = rng.uniform(0.107, 0.24)
                tip = BASE + rng.uniform(0.17, 0.32)
                p = (a + u * length * 0.52, b + v * length * 0.52)
                s.mesh(
                    [
                        (a, b, BASE + 0.101),
                        (p[0] + v * 0.056, p[1] - u * 0.056, tip - 0.011),
                        (a + u * length, b + v * length, tip),
                        (p[0] - v * 0.056, p[1] + u * 0.056, tip - 0.027),
                    ],
                    [(0, 1, 2), (2, 3, 0)],
                    rng.choice(("637c35", "6d9249", "405f30", "557331")),
                )
        for sign in (-1, 1):
            bank.shrub(
                s, rng, x + sign * (w * 0.5 - 0.54), y + sign * (d * 0.5 - 0.54), 0.89
            )


def charging_stair(s):
    planting(s)
    upper_apron(s)
    inner, outer = LEFT + CHEEK, RIGHT - CHEEK
    steel = "858882"
    for start, end, low, top, count, rest in flights():
        for j in range(count + bool(rest)):
            x = start + j * GOING
            w = GOING if j < count else rest
            z = low + RISE * min(count, j + 1)
            face = [(x, inner, z), (x + w, inner, z), (x + w, outer, z), (x, outer, z)]
            s.mesh(face, [(0, 1, 2, 3)], PAVERS)
            s.step(*face)
            if j < count:
                s.mesh(
                    [*face, (x, inner, z - RISE), (x, outer, z - RISE)],
                    [(4, 0, 3, 5)],
                    "aea59b",
                )
                s.box(
                    (x + 0.031, CENTRE, z + 0.0015),
                    (0.041, CLEAR - 0.09, 0.003),
                    "dfd7c6",
                )
                for dx in (0.063, 0.081):
                    s.box(
                        (x + dx, CENTRE, z + 0.001),
                        (0.007, CLEAR - 0.09, 0.002),
                        "948b7d",
                    )
        for y in (LEFT + CHEEK / 2, RIGHT - CHEEK / 2):
            for u, v, z1, z2 in [(start, end, low, top), (end, end + rest, top, top)]:
                if v - u < 0.01:
                    continue
                # Vertical cuts keep cheeks continuous at the landings.
                for bottom, upper, colour in [
                    (-0.53, 0.225, "b2a99a"),
                    (0.225, 0.28, TRIM),
                ]:
                    corners = [
                        (x, y + dy, h + dz)
                        for dz in (bottom, upper)
                        for x, h, dy in (
                            (u, z1, -CHEEK / 2),
                            (v, z2, -CHEEK / 2),
                            (v, z2, CHEEK / 2),
                            (u, z1, CHEEK / 2),
                        )
                    ]
                    s.mesh(
                        corners,
                        [
                            (0, 3, 2, 1),
                            (4, 5, 6, 7),
                            (0, 1, 5, 4),
                            (1, 2, 6, 5),
                            (2, 3, 7, 6),
                            (3, 0, 4, 7),
                        ],
                        colour,
                    )
                for h in (0.59, 0.98):
                    s.beam((u, y, z1 + h), (v, y, z2 + h), 0.052, 0.052, steel)
                posts = math.ceil((v - u) / 1.26)
                for k in range(posts + int(v >= END - 0.01)):
                    x, z = mix(u, v, k / posts), mix(z1, z2, k / posts)
                    s.box((x, y, z + 0.619), (0.05, 0.05, 0.72), steel)
                # Small contiguous rail sections follow the pitch of each
                # run, keeping the outside verges separate from the treads.
                for k in range(posts):
                    t = (k + 0.5) / posts
                    p = (mix(u, v, t), y, mix(z1, z2, t) + 0.43)
                    s.barriers.append((p, ((v - u) / posts, CHEEK, 1.12), 0))

    # Tree wells stand clear of the central sightline from the top landing.
    for tree, (x, y) in [*PIT_TREES.items(), (12193, WALK_TREE)]:
        z = BASE if x < FOOT else landing_height(s, x, y)
        # At the road end the paving rises across the tree well. Extend
        # the footing below the low edge without raising the rim.
        skirt = 0.06 if (x, y) == WALK_TREE else 0.0
        # The mature tree beside the double canopy has wide buttress roots.
        radius = 1.19 if tree == 4555 else 0.735
        s.cylinder(
            (x, y, z + 0.026 - skirt / 2), radius - 0.057, 0.066 + skirt, "554438", 24
        )
        for k in range(24):

            def ring(j, x=x, y=y, z=z, radius=radius, skirt=skirt):
                a = j * math.tau / 24
                return (
                    x + radius * math.cos(a),
                    y + radius * math.sin(a),
                    z + 0.056 - skirt / 2,
                )

            s.beam(ring(k), ring(k + 1), 0.142, 0.158 + skirt, "d6c1ae")
        width = 2 * (radius - 0.14)
        s.barriers.append(((x, y, z + 0.075), (width, width, 0.15), 0))
    for x, y in [(-1028.4, 356.98), (-1034.5, 345.46), (-1046.4, 362.26)]:
        s.cylinder((x, y, BASE + 1.96), 0.051, 3.92, "344940")
        s.cylinder((x, y, BASE + 0.23), 0.104, 0.46, "3d5149")
        s.box((x, y, BASE + 3.99), (0.31, 0.31, 0.19), "3d5149")
        s.box((x, y, BASE + 3.89), (0.251, 0.251, 0.027), "fffceb")
        s.barriers.append(((x, y, BASE + 1.98), (0.15, 0.15, 3.96), 0))
