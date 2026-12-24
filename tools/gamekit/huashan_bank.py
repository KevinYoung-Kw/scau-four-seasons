# SPDX-License-Identifier: MIT
"""No. 11 stair and No. 9 parcel forecourt. ENU, metres."""

from itertools import pairwise
from math import acos, cos, hypot, pi, sin
from random import Random

TOE_X = -986.6
TOE_Y = 290.42
HALF = 2.84
BUMP_X = TOE_X - 0.83
BUMP_WIDTH = 0.404
# The west face of the planting is in line with the near edge of the strip.
ISLAND = BUMP_X - BUMP_WIDTH / 2
WALK_Y = 297.5
# The speed strip, trike apron and stair foot are one level. The stair
# follows the No. 11 gable, not the centreline of the bend.
BAY_BED = 0.15
APRON_BED = BAY_BED
STAIR_X = -987.20
STAIR_Y = 300
STAIR_PAD = 296.0
TOP_BED = 5.05
STEPS_PER_FLIGHT = 9
STEP_COUNT = 3 * STEPS_PER_FLIGHT
STEP_RUN = 0.28
# End the last tread on a whole terrain row, flush with the upper court.
STEP_LANDING = 1.22
STAIR_END = STAIR_Y + STEP_COUNT * STEP_RUN + 2 * STEP_LANDING
STEP_RISE = (TOP_BED - APRON_BED) / STEP_COUNT
WEST_WALL = -1016
# Original standing surface at the truck. Keep the same centimetre
# support after quantisation on both concrete and asphalt.
APPROACH = -1034
BAY_EAST = -990
TILE_END = -1010
PAVING = 0.082
ASPHALT = "4a4b51"
STONE = "e3ddd2"
LINE = "efbe42"
TURF = "729346"
CLAY = "856656"
BRICK_START = -992.5
BRICK_Y = 294.5


def limit(v):
    return max(0, min(1, v))


def ease(v):
    t = limit(v)
    return t * t * (3 - 2 * t)


# The far end of the locker walk still has a visible riser. Only the
# lakeside approach beyond the last cabinet returns to the old level.
def tile_bed(x):
    return 0.66 + 0.18 * ease((-1020 - x) / 6)


def curve(t):
    # Tangents at the foot and main road, traced between the two drawn arcs.
    a, b, c, d = (1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t**3
    return (
        TOE_X * a - 978.31 * b - 969.62 * c - 966.12 * d,
        TOE_Y * a + 291.13 * b + 294.26 * c + 301.24 * d,
    )


def alignment():
    points = [
        (-1016 + 0.5 * i, 292.27 - 1.91 * ease((0.5 * i - 9) / 19.5)) for i in range(59)
    ]
    points.extend(curve(i / 60) for i in range(61))
    result = []
    dist = 0
    for i, p in enumerate(points):
        if i:
            dist += hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1])
        a, b = points[max(0, i - 1)], points[min(i + 1, len(points) - 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        norm = hypot(dx, dy)
        result.append((*p, -dy / norm, dx / norm, dist))
    return result


AXIS = alignment()
START = AXIS[59][-1]
LENGTH = AXIS[-1][-1] - START


def project(x, y):
    # Interpolate the closest station on the bend, then offset normal to it.
    if x < TOE_X - 0.8:
        return x - TOE_X, y - (292.27 - 1.91 * ease((x + 1007) / 19.5))
    near = min(
        range(57, len(AXIS)),
        key=lambda i: (AXIS[i][0] - x) ** 2 + (AXIS[i][1] - y) ** 2,
    )
    a, b, n, m, s = AXIS[near]
    return s - START + (x - a) * m - (y - b) * n, (x - a) * n + (y - b) * m


def profile(d):
    # Keep the entire straight beside the lockers level in both directions.
    # Keep both sides of the strip on the level section. Use the first
    # full survey station east of the strip to start the climbing lane.
    start = -987.0 - TOE_X
    if d <= start:
        return BAY_BED
    t = limit((d - start) / (LENGTH - 1.9 - start))
    ramp = min(t, 0.1) ** 2 * 5 + max(0, min(t, 0.87) - 0.1)
    u = max(0, t - 0.87)
    return BAY_BED + (4.67 - BAY_BED) * (ramp + u - u * u / 0.26) / 0.885


def foot(x):
    return APRON_BED


def stair_bed(y):
    # Set the terrain just beneath the treads. Keep each intermediate
    # landing horizontal right up to the start of the next flight.
    along = y - STAIR_Y
    run = STEPS_PER_FLIGHT * STEP_RUN
    pitch = run + STEP_LANDING
    # Interpolating the half-metre height field rounds the inside of
    # each landing by up to 81 mm. Leave another 20 mm under the treads
    # to keep even the quantised field below the landing at that corner.
    clearance = 0.01 * max(0, min(2, along, STAIR_END - y))
    flights = sum(limit((along - j * pitch) / run) for j in range(3))
    return APRON_BED + STEP_RISE * STEPS_PER_FLIGHT * flights - clearance


def stair_side(x, y):
    # Follow the flight at its cheek, fading into the existing upland.
    # The previous road cross-section left a cliff halfway up this face.
    u = ease((x + 985.5) / 4.5)
    plateau = 4.77 + 0.017 * (y - STAIR_Y)
    return stair_bed(y) * (1 - u) + plateau * u


# No. 9. Tie the lower flight to the covered walkway and preserve the
# middle landing on the existing cross route from the parking area.
ARCADE_TOP = 1.345
PARK_RUN = 0.28
PARK_FLIGHTS = ((-966.2, 12, ARCADE_TOP, 3.36), (-960.75, 6, 3.36, 4.41))


def landing(x):
    height = ARCADE_TOP
    for start, count, low, high in PARK_FLIGHTS:
        height += (high - low) * limit((x - start) / (PARK_RUN * count))
    return height - 0.08


def bed(x, y):
    d, across = project(x, y)
    z = profile(d)
    if across < -HALF:
        # Connect the west entrance through the tile strip only. The
        # transition ends before the first scooter and the marked bays.
        if x <= BAY_EAST:
            access = ease((TILE_END - x) / 2) * limit((288 - y) / 4)
            return z + (tile_bed(x) - z) * access
        # Continuous concrete from the cabinet deck to the driveway.
        # Ease the entire width into the climbing lane instead of piling
        # a sharp high spot against a narrow crossing between planters.
        south = BAY_BED + (landing(x) - BAY_BED) * ease((x - BAY_EAST) / 5.25)
        edge = 284.03 + 3.47 * ease((x + 978) / 11)
        t = limit((y - edge) / max(0.25, y - across - HALF - edge))
        return south + (z - south) * (0.86 * t + 0.14 * ease(t))
    if x >= WEST_WALL and across <= HALF:
        return z
    # Keep the flat line through the two west paving joints too. Spread
    # the crossfall towards No. 11 across the shoulder beyond the lane.
    if x <= BAY_EAST:
        # Clear the half-metre cells under the asphalt before climbing.
        corner = ease((WEST_WALL - x) / 6)
        shoulder = y - across + HALF + 0.38 - 1.49 * corner
        end = WALK_Y + 0.65 * ease((-995 - x) / 5) - 2.15 * corner
        t = limit((y - shoulder) / (end - shoulder))
        north = 0.84 + (foot(x) - 0.84) * ease((x + 1022) / 6)
        return z + (north - z) * t
    if x <= -985.5:
        if y >= STAIR_Y and x >= -988.5:
            return stair_bed(y)
        if y >= STAIR_PAD:
            return APRON_BED
        margin = 0.38 * ease((ISLAND - x) / (ISLAND - BAY_EAST))
        t = limit(
            (across - HALF - margin) / max(0.1, STAIR_PAD - y + across - HALF - margin)
        )
        return z + (APRON_BED - z) * ease(t)
    if y >= STAIR_Y and x <= -981:
        return stair_side(x, y)
    # A smooth, monotone bank on the right of the stair. The former
    # sinusoidal bulge buried the first tread when viewed from the road.
    t = (across - HALF) / max(0.1, WALK_Y - y + across - HALF)
    blend = ease((x + 985.5) / 4.5)
    t = t * (1 - blend) + (across - HALF) / 4.2 * blend
    rim = stair_side(x, min(STAIR_Y, max(WALK_Y, y)))
    h = z + (max(z, rim) - z) * (0.65 * ease(t) + 0.35 * limit(t))
    # Keep the embankment monotone right up to the mouth of the stair.
    return h + (rim - h) * ease((y - 296) / 2) * (1 - ease((x + 982) / 2))


def reshape(change):
    # The half-metre cell against the gable belongs to the stair too.
    # Leaving this column at the native ground height raised a saw-tooth
    # ridge by up to 82 cm against the left cheek of the stair.
    for j in range(600, 625):
        y = j / 2
        # Finish the low strip against the corner tile before rising
        # along the wall. The first off-grid cheek is above this cell.
        h = APRON_BED if y <= STAIR_Y + 0.5 else stair_bed(y)
        change(-988.5, y, h, 1 - ease((y - STAIR_END) / 2.5))
    # Sink the last terrain cells behind the masonry too. Otherwise a
    # coarse high corner can poke through the tile strip or lift a wheel.
    for i in range(2 * WEST_WALL, -1977):
        x = i / 2
        for y in (300.5, 301.0, 301.5, 302.0):
            change(x, y, foot(x), 1)

    # Use a single surface across both edges of the lane. Keep the stair
    # landing, the west delivery bay and the main campus street intact.
    # The old two-metre terrain samples ended in a vertical wedge at the
    # west end of the window band. Taper over the width of one room.
    for i in range(-2048, -2032):
        x = i / 2
        for j in range(592, 601):
            y = j / 2
            grade = ease((y - 296) / 4)
            extent = ease((-1016 - x) / 7)
            base = bed(x, 296)
            height = base + (1.02 + 3.05 * extent - base) * grade
            change(x, y, height, ease((x + 1024) / 3.25))
    for i in range(2 * APPROACH, -1887):
        x = i * 0.5
        for j in range(568, 618):
            y = j * 0.5
            if x < WEST_WALL and y >= 296:
                continue
            if x < BAY_EAST and y < 286:
                continue
            if y >= STAIR_Y and x <= -981:
                continue

            if x >= -965.5 and y <= 287.5:
                change(x, y, landing(x), limit((-944 - x) / 2))
                continue
            if x < APPROACH + 4 and y < 290:
                # The lake-side corner spans two coarse cells. Interpolating
                # the old hillside here would leave a spike at the tree.
                if y >= 286:
                    edge = 0.54 - 0.15 * min(2, y - 286) - 0.03 * max(0, y - 288)
                    h = bed(x, y)
                    change(x, y, h + (edge - h) * ease((APPROACH + 4 - x) / 4), 1)
                continue
            if x < APPROACH + 4:
                # Join the native lakeside road at its own elevation.
                # Do not extend the old locker sill across the junction.
                fade = ease((x - APPROACH) / 4)
            elif x <= -985.5:
                fade = 1
            else:
                d, n = project(x, y)
                fade = min(
                    limit((LENGTH - 0.95 - d) / 2.0), limit((8.3 - abs(n)) / 2.25)
                )
                if y < 292 and x >= -978:
                    fade = max(fade, limit((292 - y) / 4) * limit((-944 - x) / 2))
                if x >= -964 and y > 288:
                    fade *= limit((-950 - x) / 9)
                # Continue the grade from the stair shoulder up to the
                # roadside lawn. The former diagonal cutoff left a ridge
                # on one side of the parking approach and a hollow below it.
                if -972 <= x <= -959 and 288 <= y < 295:
                    shoulder = (1 - ease((y - 292) / 3)) * (1 - ease((x + 962) / 3))
                    fade = max(fade, shoulder)
                if y >= 300:
                    fade *= limit((309 - y) / 3)
                # The old terrain rises through the pavement between the
                # two-metre supports if the lane mask fades at the sill.
                if -990 <= x <= -977 and y <= 287.5:
                    fade = 1
                if -985.5 < x <= -972 and 297 <= y < 305:
                    fade = 1
            if fade <= 0:
                continue
            h = bed(x, y)
            # Run the upper shoulder into the main road without the old
            # vertical seam at the eastern end of the stair planting.
            if -981 <= x < -972 and 297 <= y < 305:
                top = 4.77 + 0.017 * (y - STAIR_Y)
                weight = ease((y - 297 - 0.27 * (x + 981)) / 2)
                h += (top - h) * weight * ease((-972 - x) / 2)
            if (i % 4 or j % 4) and not (
                -981 <= x <= -972
                and 297 <= y < 305
                or -994 <= x <= -987.5
                and 293.5 <= y <= WALK_Y
                or -991 <= x < -985
                and 286 < y <= 289
            ):
                a, b = x // 2 * 2, y // 2 * 2
                u, v = (x - a) * 0.5, (y - b) * 0.5
                test = sum(
                    bed(a + r, b + t) * p * q
                    for r, p in [(0, 1 - u), (2, u)]
                    for t, q in [(0, 1 - v), (2, v)]
                )
                if (
                    abs(h - test) < 0.037
                    and 286 < y < 299.5
                    and fade >= 1
                    and x < -966
                    and h != BAY_BED
                ):
                    continue
            change(x, y, h, fade)


def routing(rows, write):
    from huashan import corridor

    approach = rows["693383719.0"]
    approach[2] = 5.52
    approach[4] = (
        [[-1044.61, -292.32], [-1023.1997, -292.1329]]
        + [[round(x, 4), -round(y, 4)] for x, y, *_ in AXIS[:59:6]]
        + [[TOE_X, -TOE_Y]]
    )
    ramp = rows["865860595.0"]
    ramp[2] = 2 * HALF
    ramp[4] = [[round(x, 4), -round(y, 4)] for x, y, *_ in AXIS[59::5]]
    # The new join lies on the existing main-road segment.
    main = rows["1062376768.0"][4]
    k = next(i for i, p in enumerate(main) if p[0] == -972.21)
    main.insert(k + 1, ramp[4][-1])
    rows["hs.link.d08-09.4"][4] = [
        ramp[4][-4],
        [-965.42, -292.48],
        [-962.1, -288.34],
        [-962.1, -286.49],
    ]
    for x, z, _ in corridor(ramp[4], HALF - 0.14):
        write(x, z, 10)


def split(poly, distance):
    left, right = [], []
    for a, b in pairwise(poly + poly[:1]):
        da, db = distance(a), distance(b)
        if da <= 0:
            left.append(a)
        if da >= 0:
            right.append(a)
        if da * db < 0:
            t = da / (da - db)
            p = tuple(v + t * (w - v) for v, w in zip(a, b))
            left.append(p)
            right.append(p)
    return left, right


def crest(s):
    # The old triangular path ended in mid-air over the stair. Clip each
    # support triangle to the curved pavement boundaries so both materials
    # meet at the exact same point and elevation, even across diagonals.
    def draw(poly, colour):
        for j in range(2, len(poly)):
            tri = (poly[0], poly[j - 1], poly[j])
            if clipped:
                s.junction.base(tri, colour)
            else:
                s.mesh(tri, [(0, 1, 2)], colour)

    # Follow the two former sidewalk alignments and soften their corner.
    # Four edges of a rectangular patch must never define the visible kerb.
    def boundary(p):
        x, y, _ = p
        approach = (x + 978.0 - 0.79 * (y - 302.7)) * 0.785
        along = (x + 975.2 + 0.89 * (y - 306.2)) * 0.747
        turn = (approach + along + hypot(approach - along, 1.74)) / 2
        end, tip = y - 301.05, x + 979.16
        end = (end + tip - hypot(end - tip, 1.25)) / 2
        return (turn + end - hypot(turn - end, 1.35)) / 2

    def road_edge(p):
        # The shared mitre of the two 4.1 m Huashan Road sections.
        # Clip the upper landing to its near edge. Adjacent paving of
        # the No. 10/11 square ends at x=-985.60 on the other side.
        dx = p[0] + 984.907
        return p[1] - (316.938 - dx * (1.727 if dx < 0 else 1.112))

    for i in range(-1970, -1940):
        for j in range(594, 628):
            if i < -1962 and j < 620:
                continue
            if i >= -1946 and j >= 616:
                continue
            q = []
            for a, b in ((0, 0), (1, 0), (1, 1), (0, 1)):
                x, y = (i + a) / 2, (j + b) / 2
                q.append((x, y, s.ground(x, y) + PAVING))
            for tri in ([q[0], q[1], q[2]], [q[0], q[2], q[3]]):
                # Only the colour is split. Keep the full supporting
                # triangle for centimetre-quantised pedestrian contacts.
                clipped = hasattr(s, "junction") and i >= -1956
                if not clipped:
                    s.paving.append(tuple(tri))
                # The grey scooter in clip 5 is standing on the return
                # of the landing, just behind the hazard post.
                if i / 2 < -981.5 and j / 2 >= 310:
                    landing, street = split(tri, road_edge)
                    draw(landing, "c5b9a6")
                    draw(street, ASPHALT)
                    continue
                verge, outside = split(tri, lambda p: boundary(p) + 1.62)
                walk, road = split(outside, boundary)
                # Return to the existing uphill asphalt below the crest.
                if j < 603:
                    base, verge = split(
                        verge, lambda p: project(*p[:2])[1] - HALF + 0.18
                    )
                    draw(base, ASPHALT)
                draw(verge, TURF)
                if walk:
                    joint, flag = split(walk, lambda p, j=j: p[1] - j / 2 - 0.011)
                    draw(joint, "938e84")
                    draw(flag, "b7b2a5")
                draw(road, ASPHALT)

    # Close the wedge between the landing, the court and the road.
    # The old native verge ended below the walk in this corner.
    tip = -984.907 + (316.938 - 314) / 1.112
    xs = [-985.6, -985.25, -984.907, -984.5, -984, -983.5, -983, -982.5, tip]
    for a, b in pairwise(xs):
        for j in range(8):
            points = []
            for x, y in ((a, 0), (b, 0), (b, 1), (a, 1)):
                v = 314 - road_edge((x, 314)) * (j + y) / 8
                points.append((x, v, s.ground(x, v) + PAVING))
            for idx in ((0, 1, 2), (0, 2, 3)):
                if b == tip and idx[1] == 1:
                    continue
                tri = tuple(points[k] for k in idx)
                draw(tri, "c5b9a6")
                s.paving.append(tri)


def lane_height(x):
    # One value per cross-section, shared by both incident strips and by
    # the two cut shoulders. The old per-strip offset left a crack per row.
    return PAVING + 0.002 + 0.029 * ease((x + 987) / 2.5)


def offset(p, t):
    x, y, n, m, _ = p
    return x + n * t, y + m * t


def paving(s):
    # The painted edge curls around the grass in clip 5 (5-8 s).
    # Match both the road tangent and the line of the brick path.
    turn = next(p for p in AXIS if p[0] > TOE_X)
    x0, y0, nx, ny, _ = turn
    radius = (x0 + HALF * nx - ISLAND) / (1 - nx)
    cx, cy = ISLAND + radius, y0 + (HALF + radius) * ny

    def planted(p):
        return hypot(min(0, p[0] - cx), min(0, p[1] - cy)) - radius

    def quad(points, colour, lift=0.095, walk=False, base=False):
        q = [
            (x, y, s.ground(x, y) + (lift[i] if isinstance(lift, tuple) else lift))
            for i, (x, y) in enumerate(points)
        ]
        if hasattr(s, "junction") and walk:
            if base and colour is not None and q[0][0] >= -978:
                s.junction.base(q, colour)
                return
            if base:
                parts = [(q, colour)]
                if colour is None:
                    parts = []
                    for tri in (q[:3], [q[0], q[2], q[3]]):
                        parts.extend(zip(split(tri, planted), (TURF, ASPHALT)))
                for poly, tint in parts:
                    for face in s.junction.margin(s, poly):
                        s.mesh(face, [(0, 1, 2)], tint)
                        s.paving.append(face)
                return
            s.junction.lane(q)
        if colour is None:
            # Split the visible surface only. The pedestrian support
            # follows the original half-metre triangles without overlap.
            for tri in (q[:3], [q[0], q[2], q[3]]):
                lawn, lane = split(tri, planted)
                for poly, tint in ((lawn, TURF), (lane, ASPHALT)):
                    if len(poly) >= 3:
                        s.mesh(poly, [range(len(poly))], tint)
        else:
            s.mesh(q, [(0, 1, 2), (0, 2, 3)], colour)
        if walk:
            s.paving.extend([(q[0], q[1], q[2]), (q[0], q[2], q[3])])

    def kerb(a, b):
        s.beam(
            (*a, s.ground(*a) + 0.172), (*b, s.ground(*b) + 0.172), 0.143, 0.163, STONE
        )

    # Apron, grass beyond the return, brick path, and shoulders under the bend.
    for i in range(-2032, -1916):
        x = 0.5 * i
        for j in range(572, 615):
            y = 0.5 * j
            if x < -1008 and y < 290:
                continue
            if x < -986 and y >= 300:
                continue
            d, n = project(x + 0.25, y + 0.25)
            # The upper paving is clipped to the bend below. A distance
            # cutoff here used to omit the final column of brick pavers.
            if -981 <= x < -970 and y >= 297:
                continue
            if (
                x >= -986
                and not (-986 <= x < -981 and 297 <= y < 300)
                and (d > LENGTH - 2.8 or abs(n) > 6.8)
                and not (x < -966 and y < 290)
                and not (-972 <= x < -958 and 288 <= y < 295)
            ):
                continue
            if x >= -986 and y >= 300 and x < -981:
                continue
            # The covered arcade, both flights and their shoulders have
            # their own continuous paving and collision to this seam.
            if x >= -978 and y < 288:
                continue
            col = TURF
            # Continue the paving under the lane edge so the curved
            # boundary cannot reveal a triangle of soil beside the truck.
            if n < -HALF + 0.34 and (x < -974 or y < 286.5):
                col = "bab8b2"
            if n > HALF - 0.34 and x < -987.5 and y < WALK_Y:
                col = ASPHALT
            if -988 <= x <= -986.5 and 293 <= y < BRICK_Y:
                col = None
            if BRICK_START <= x < -987.5 and BRICK_Y <= y < WALK_Y:
                col = CLAY
            if WEST_WALL <= x < -988 and WALK_Y <= y < STAIR_Y:
                col = CLAY
            if -988 <= x < -985.5 and STAIR_PAD <= y < STAIR_Y:
                col = "847f77"
            under_road = -HALF + 0.21 < n < HALF - 0.21
            if x <= BAY_EAST and -HALF - 0.35 < n < -HALF + 0.35:
                # Carry the concrete underneath the angled asphalt edge.
                # A higher square cell used to show through at the toe.
                col = "bab8b2"
                under_road = False
            if under_road:
                col = ASPHALT
            quad(
                [(x, y), (x + 0.5, y), (x + 0.5, y + 0.5), (x, y + 0.5)],
                col,
                0.061
                if under_road or (-990 < x < -987 and -HALF < n < -HALF + 0.35)
                else PAVING,
                True,
                base=True,
            )

    crest(s)

    # Save the last intact cross-section of the bend. The final 3 m
    # turn into the surveyed main-road edge, not the back of its kerb.
    for a, b in pairwise(AXIS):
        if a[4] >= START + LENGTH - 5.18:
            break
        for k in range(16):
            u, v = HALF * (k / 8 - 1), HALF * ((k + 1) / 8 - 1)
            # The reassembled road uses shared edge vertices. Keep the
            # survey's legacy strip height for the isolated artist preview.
            quad(
                [offset(a, u), offset(b, u), offset(b, v), offset(a, v)],
                ASPHALT,
                tuple(lane_height(p[0]) for p in (a, b, b, a))
                if hasattr(s, "junction")
                else lane_height(a[0]),
                True,
            )
        for sign in (-1, 1):
            if sign < 0 and a[0] < BUMP_X:
                continue
            if sign > 0 and a[4] < turn[4]:
                continue
            if a[4] > START + LENGTH - 3.45:
                continue
            if sign > 0 or a[0] >= -975:
                kerb(offset(a, HALF * sign), offset(b, HALF * sign))
            h = sign * (HALF - 0.23)
            quad(
                [
                    offset(a, h - 0.045),
                    offset(b, h - 0.045),
                    offset(b, h + 0.045),
                    offset(a, h + 0.045),
                ],
                LINE,
                0.139,
            )
    s.parcel_edge = [
        (x, y, s.ground(x, y) + PAVING + 0.031)
        for x, y in (offset(a, HALF * (j / 8 - 1)) for j in range(17))
    ]
    # Radial joints share both ends. A flush brick channel takes over at
    # the straight edge of the walk, with no raised kerb across the stair.
    prev = None
    for j in range(14):
        a = acos(nx) * max(0, 1 - j / 12)
        dx, dy = cos(a), sin(a)

        end_y = BRICK_Y if j == 13 else cy

        def point(offset, dx=dx, dy=dy, end_y=end_y):
            return cx - (radius + offset) * dx, end_y - (radius + offset) * dy

        paint = [point(0.185), point(0.275)]
        rim = [point(0.0715), point(-0.0715)]
        rise = 0.159 - 0.129 * ease((j - 8) / 5)
        sides = [
            (x, y, s.ground(x, y) + PAVING + lift)
            for x, y in rim
            for lift in (-0.07, rise)
        ]
        if prev is not None:
            old_paint, old_sides = prev
            quad([*reversed(old_paint), *paint], LINE, 0.139)
            s.mesh(old_sides + sides, [(1, 5, 4, 0), (3, 7, 5, 1), (2, 6, 7, 3)], STONE)
        prev = paint, sides
    brick_walk(s)
    speed_strip(s)
    verge(s)
    upper_landing(s)


# Distance along the edge of the first MAIN segment. Keep a wide,
# flared entrance between the dropped pavement and the returning path.
MOUTH = (13.34, 21.54)
# 17 cm kerb + 3 paving courses + 76 cm of sloping verge.
VERGE = 1.88 + 0.76


def tie_in(s, edge):
    """Continue the bank up to 17 shared vertices of the through road."""
    inner = s.parcel_edge
    prev = inner
    borders = [[inner[0]], [inner[-1]]]
    for j in range(1, 11):
        t = j / 10
        row = []
        for i, (a, b) in enumerate(zip(inner, edge, strict=True)):
            # Round out the visible corners, but keep the original tangent
            # through the middle of the lane. End each side parallel to MAIN.
            f = (i - 8) / 8
            flare = f * abs(f) ** 3
            u = t
            along = t * (1 - t) * flare * 1.26
            x = a[0] + (b[0] - a[0]) * u + 0.796 * along
            y = a[1] + (b[1] - a[1]) * u - 0.606 * along
            # Approximate the bank grade at the foot, ease to the actual
            # road crossfall at the crest, across the full width.
            h = a[2] + (b[2] - a[2]) * (1 - (1 - u) ** 1.78)
            row.append((x, y, h) if j < 10 else b)
        borders[0].append(row[0])
        borders[1].append(row[-1])
        if hasattr(s, "junction"):
            s.junction.lane([prev[0], row[0], row[-1], prev[-1]])
        # The through lane uses a less blue asphalt. Blend the two actual
        # material ramps across the ten curved courses, at bake time.
        ink = "".join(
            f"{round(int(ASPHALT[k : k + 2], 16) * (1 - t) + int('515456'[k : k + 2], 16) * t):02x}"
            for k in (0, 2, 4)
        )
        for k in range(16):
            a, b, c, d = prev[k], row[k], row[k + 1], prev[k + 1]
            s.mesh((a, b, c, d), [(0, 1, 2), (0, 2, 3)], ink)
            s.paving.extend(((a, b, c), (a, c, d)))
        if j <= 6:
            for side in (-1, 1):

                def stripe(r, u, side=side):
                    q, v = (r[0], r[1]) if side < 0 else (r[-1], r[-2])
                    w = u / hypot(v[0] - q[0], v[1] - q[1])
                    return tuple(x + (y - x) * w for x, y in zip(q, v))

                pts = [
                    stripe(r, u)
                    for r, u in (
                        (prev, 0.185),
                        (row, 0.185),
                        (row, 0.275),
                        (prev, 0.275),
                    )
                ]
                s.mesh(
                    [(x, y, h + 0.021) for x, y, h in pts], [(0, 1, 2), (0, 2, 3)], LINE
                )
        prev = row
    return borders


def shoulders(s, rail, far, road):
    # Both borders are stitched before the draw is assigned to a material.
    for tri, colour in s.junction.edges(rail, far, road):
        s.mesh(tri, [(0, 1, 2)], colour)
        a, b, c = [(round(p[0] * 100), round(p[1] * 100)) for p in tri]
        if (b[0] - a[0]) * (c[1] - a[1]) > (c[0] - a[0]) * (b[1] - a[1]):
            s.paving.append(tri)


def speed_strip(s):
    # Clip 5, 3.0-3.5 s: two narrow reflectors on each rounded rubber
    # module. Keep the old footprint and crest. Sample both shoulders
    # independently so the leading edge follows the climbing asphalt.
    half = BUMP_WIDTH / 2
    section = [
        (-half, 0.074),
        (-half, 0.118),
        (-0.116, 0.173),
        (0, 0.192),
        (0.116, 0.173),
        (half, 0.118),
        (half, 0.074),
    ]
    n = len(section)
    faces = [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    faces.extend((i, i + 1, i + 1 + n, i + n) for i in range(n - 1))
    count = 25
    span = 5.166
    pitch = span / count
    for i in range(count):
        y = TOE_Y - span / 2 + i * pitch
        verts = [
            (BUMP_X + u, v, s.ground(BUMP_X + u, v) + h)
            for v in (y + 0.001, y + pitch - 0.001)
            for u, h in section
        ]
        s.mesh(verts, faces, ("343438", "38373a", "333337")[i % 3])
        # Interpolate points on the sloping faces, avoiding separate
        # raised blocks and the rectangular shadow beneath each decal.
        for k, lo, hi in [(1, 0.44, 1), (2, 0, 0.72), (3, 0.28, 1), (4, 0, 0.56)]:
            band = []
            for u, v in ((lo, 0.292), (hi, 0.292), (hi, 0.708), (lo, 0.708)):
                point = [
                    (1 - v) * ((1 - u) * verts[k][j] + u * verts[k + 1][j])
                    + v * ((1 - u) * verts[k + n][j] + u * verts[k + n + 1][j])
                    for j in range(3)
                ]
                point[2] += 0.003
                band.append(point)
            s.mesh(band, [(0, 1, 2, 3)], ("d4aa45", "c69b3a", "cca544")[i % 3])


def brick_walk(s):
    # The window path bends out to the tricycle. Smaller red pavers
    # continue to the grey stone landing, with a channel along the turf.
    rng = Random(1106)
    bricks = ("b38a77", "ae8573", "b78970", "ae8371", "a97f6e")

    def flag(x0, x1, y0, y1, tint, lift=None):
        if lift is None:
            # Match the asphalt draw bias on the level apron.
            lift = 0.010
        # Bend the long pavers at half-metre terrain seams. A straight
        # chord can otherwise disappear under the raised brick shoulder.
        seam = x0 // 0.5 * 0.5 + 0.5
        if x0 < seam < x1 - 0.0001:
            flag(x0, seam, y0, y1, tint, lift)
            flag(seam, x1, y0, y1, tint, lift)
            return
        verts = [
            (x, y, s.ground(x, y) + PAVING + lift)
            for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))
        ]
        s.mesh(verts, [(0, 1, 2), (0, 2, 3)], tint)

    def rows(lo, hi, y0, y1, width, depth):
        for j in range(round((y1 - y0) / depth)):
            y = y0 + depth * j
            x = lo - (j % 2) * width / 2
            while x < hi - 0.009:
                a, b = max(x, lo), min(x + width, hi)
                flag(
                    a + 0.003,
                    b - 0.003,
                    y + 0.003,
                    y + depth - 0.003,
                    rng.choice(bricks),
                )
                x += width

    rows(WEST_WALL, BRICK_START, WALK_Y, STAIR_Y, 0.375, 0.5 / 3)
    rows(BRICK_START, -988, WALK_Y, STAIR_Y, 0.25, 0.125)
    rows(BRICK_START, ISLAND - 0.074, BRICK_Y, STAIR_PAD, 0.25, 0.125)
    rows(BRICK_START, -988, STAIR_PAD, WALK_Y, 0.25, 0.125)
    for i in range(round((STAIR_PAD - BRICK_Y) / 0.125)):
        y = BRICK_Y + i * 0.125
        flag(ISLAND - 0.073, ISLAND + 0.132, y, y + 0.12, "a57966", 0.03)
        flag(ISLAND - 0.137, ISLAND - 0.073, y, y + 0.125, "604e40", 0.013)
    for i in range(5):
        for j in range(round(2 * (STAIR_Y - STAIR_PAD))):
            x, y = -988 + i * 0.5, STAIR_PAD + j * 0.5
            flag(x + 0.003, x + 0.497, y + 0.003, y + 0.497, "b0a99a")


def upper_landing(s):
    # Clip 5, 20-23 s. An open four-level rack faces the landing.
    # Its pale end panel and green plinth face the stair.
    x, y = -988.09, 311.22
    z = s.ground(x, y) + PAVING
    frame = "e1e0d5"
    s.barriers.append(((x, y, z + 0.86), (0.525, 1.65, 1.72), 0))
    # The original paving climbs a few centimetres along the wall.
    # Seat the green plinth below the low end while keeping trays level.
    s.box((x, y, z + 0.033), (0.492, 1.61, 0.218), "54825a")
    s.box((x - 0.237, y, z + 0.871), (0.024, 1.62, 1.617), "b9c1b8")
    for end in (-0.803, 0.803):
        s.box((x, y + end, z + 0.888), (0.51, 0.037, 1.663), frame)
    for h, height, colour in [
        (0.12, 0.095, "5d945e"),
        (0.197, 0.047, "89b29e"),
        (1.587, 0.176, "b3d6cc"),
        (1.695, 0.04, "508b73"),
    ]:
        s.box((x, y - 0.828, z + h), (0.51, 0.015, height), colour)
    for k in range(5):
        h = z + 0.145 + 0.386 * k
        s.box((x, y, h), (0.523, 1.627, 0.034), frame)
        s.box((x + 0.264, y, h), (0.012, 1.593, 0.032), "89a48f")
    for k, offset, colour in [
        (0, -0.53, "c54337"),
        (0, -0.2, "e6b949"),
        (1, -0.48, "c97767"),
        (1, 0.426, "d6c4ae"),
        (2, -0.21, "eee2c9"),
    ]:
        h = z + 0.162 + 0.386 * k
        s.box((x + 0.049, y + offset, h + 0.084), (0.244, 0.263, 0.168), colour)
        for side in (-1, 1):
            a = (x + 0.136, y + offset + side * 0.092, h + 0.161)
            b = (x + 0.09, y + offset, h + 0.241)
            s.beam(a, b, 0.016, 0.016, frame)
    # Diagonal hazard bands on the short post to the right of the flight.
    x, y = -985.31, 310.51
    z = s.ground(x, y) + PAVING
    s.barriers.append(((x, y, z + 0.307), (0.254, 0.286, 0.62), 0))
    s.box((x, y, z + 0.025), (0.32, 0.327, 0.095), "474441")
    s.box((x, y, z + 0.326), (0.254, 0.286, 0.561), "363538")
    s.box((x, y, z + 0.617), (0.271, 0.305, 0.036), "5c5851")
    for k in range(3):
        h = z + 0.076 + k * 0.162
        for side in (-1, 1):
            v = y + side * 0.146
            s.mesh(
                [
                    (x - 0.127, v, h),
                    (x + 0.127, v, h + 0.112),
                    (x + 0.127, v, h + 0.198),
                    (x - 0.127, v, h + 0.086),
                ],
                [(0, 1, 2, 3) if side < 0 else (3, 2, 1, 0)],
                "e3c66e",
            )


def shrub(s, rng, x, y, size):
    # Sparse, woody flowering shrubs in clips 5:05, 5:11 and 5:20.
    root = s.ground(x, y) + PAVING
    for i in range(7):
        theta = i * 2.4
        dx, dy = cos(theta), sin(theta)
        r = size * rng.uniform(0.16, 0.37)
        crown = root + size * rng.uniform(0.25, 0.64)
        tip = x + r * dx, y + r * dy, crown
        s.beam((x, y, root - 0.03), tip, 0.016, 0.016, "8e7756")
        for j in range(3):
            phi = theta + (j - 1) * 1.47
            a, b = cos(phi), sin(phi)
            u = tip[0] + 0.136 * a * size
            v = tip[1] + 0.136 * b * size
            h = crown + size * rng.uniform(0.046, 0.21)
            s.beam(tip, (u, v, h), 0.008, 0.008, "657143")
            for k in range(6):
                t = phi + k * 2.4
                m, n = cos(t) * size, sin(t) * size
                q = h - 0.018 * k
                verts = [
                    (u, v, q),
                    (u + 0.08 * m - 0.043 * n, v + 0.08 * n + 0.043 * m, q + 0.028),
                    (u + 0.182 * m, v + 0.182 * n, q + rng.uniform(-0.075, 0.062)),
                    (u + 0.086 * m + 0.049 * n, v + 0.086 * n - 0.049 * m, q - 0.01),
                ]
                s.mesh(
                    verts,
                    [(0, 1, 2), (2, 3, 0), (2, 1, 0), (0, 3, 2)],
                    rng.choice(("57763c", "42653a", "668348", "425f30", "738f54")),
                )
            if rng.random() < 0.29:
                for k in range(4):
                    t = phi + k * pi / 2
                    m, n = 0.051 * size * cos(t), 0.051 * size * sin(t)
                    verts = [
                        (u, v, h),
                        (u + m - n * 0.6, v + n + m * 0.6, h + 0.03),
                        (u + m + n * 0.6, v + n - m * 0.6, h + 0.046),
                    ]
                    s.mesh(
                        verts,
                        [(0, 1, 2), (2, 1, 0)],
                        rng.choice(("cf807c", "efb5ae", "e7a495")),
                    )


def verge(s):
    rng = Random(905)
    # Low grass follows the sloped surface and stays clear of the walk.
    for j in range(3600):
        if j < 1750:
            x = rng.uniform(ISLAND + 0.16, ISLAND + 1.67)
            y = rng.uniform(293.48, WALK_Y - 0.03)
        else:
            x = rng.uniform(ISLAND + 0.17, -978.65)
            y = rng.uniform(293.55, 299.4)
        _, n = project(x, y)
        if n < HALF + 0.18 or (x < -985.5 and y >= STAIR_PAD - 0.04):
            continue
        if x < -986.4 and y < 294.5 and hypot(x + 986.55, y - 294.35) > 0.91:
            continue
        z = s.ground(x, y) + PAVING - 0.012
        theta = rng.uniform(0, 2 * pi)
        dx, dy = 0.013 * cos(theta), 0.013 * sin(theta)
        h = rng.uniform(0.042, 0.078)
        s.mesh(
            [(x - dy, y + dx, z), (x + dy, y - dx, z), (x + 4 * dx, y + 4 * dy, z + h)],
            [(0, 1, 2), (2, 1, 0)],
            rng.choice(("66833d", "648c3d", "819647", "849943", "719339")),
        )
    for x, y, size in [
        (-985.02, 296.91, 0.96),
        (-984.88, 300.53, 1.03),
        (-984.75, 303.56, 0.84),
        (-984.83, 308.57, 1.08),
    ]:
        shrub(s, rng, x, y, size)
    # Whitewashed trunks on the high side seen behind the lawn.
    for x, y, r in [
        (-992.25, 298.97, 0.127),
        (-982.85, 296.39, 0.192),
    ]:
        z = s.ground(x, y) + 0.103
        s.cylinder((x, y, z + 0.467), r, 1.534, "eeeeea")
        s.cylinder((x, y, z + 2.31), r * 0.93, 2.17, "79644d")
        s.barriers.append(((x, y, z + 1.49), (r * 2, r * 2, 2.97), 0))
        for i in range(5):
            a = i * 1.257 + 0.47
            p = (
                x + 1.31 * cos(a),
                y + 1.21 * sin(a) - (1.43 if x < ISLAND else 0),
                z + rng.uniform(3.8, 5.33),
            )
            s.beam((x, y, z + 2.4), p, 0.085, 0.114, "705a45")
            for t in range(4):
                xx, yy = (
                    p[0] + rng.uniform(-1.12, 1.12),
                    p[1] + rng.uniform(-1.12, 1.12),
                )
                h = p[2] + rng.uniform(0.12, 1.41)
                s.beam(p, (xx, yy, h), 0.039, 0.04, "655443")
                shade = rng.choice(("446639", "486b39", "4e713c", "567c40"))
                points = [(xx, yy, h + 1.03), (xx, yy, h - 0.68)]
                for k in range(8):
                    theta = pi * k / 4
                    points.append(
                        (
                            xx + 1.02 * cos(theta),
                            yy + sin(theta),
                            h + rng.uniform(-0.31, 0.28),
                        )
                    )
                s.mesh(
                    points,
                    [(0, i + 2, (i + 1) % 8 + 2) for i in range(8)]
                    + [(1, (i + 1) % 8 + 2, i + 2) for i in range(8)],
                    shade,
                )
                # Coarse central crown plus thin leaf sprays break the outlines.
                for k in range(15):
                    theta = rng.uniform(0, 2 * pi)
                    r = rng.uniform(0.68, 1.27)
                    a, b = cos(theta), sin(theta)
                    cx, cy = xx + r * a, yy + r * b
                    cz = h + rng.uniform(-0.53, 0.74)
                    for j in range(2):
                        dx, dy = cos(theta + j * 2.1), sin(theta + j * 2.1)
                        verts = [
                            (cx - 0.22 * dx, cy - 0.22 * dy, cz + 0.128),
                            (cx - 0.103 * dy, cy + 0.103 * dx, cz + 0.027),
                            (
                                cx + 0.294 * dx,
                                cy + 0.294 * dy,
                                cz - rng.uniform(0.08, 0.37),
                            ),
                            (cx + 0.083 * dy, cy - 0.083 * dx, cz - 0.045),
                        ]
                        s.mesh(
                            verts,
                            [(0, 1, 2), (2, 3, 0), (2, 1, 0), (0, 3, 2)],
                            rng.choice((shade, "577239", "728d49", "54743a", "496739")),
                        )
