# SPDX-License-Identifier: MIT
"""West Garden to dorm 9 via the waterfront. All distances in ENU metres."""

import math
import struct
from itertools import pairwise
from random import Random

import huashan_bank as bank
import huashan_delivery as delivery
import huashan_lakeside as lakeside
import huashan_shelters as shelters
import huashan_sorting as sorting
import huashan_ten as ten
import huashan_yto as yto
import truck_ride
from huashan_finish import PAVERS

# Keep the original trees, including their engine collision cylinders.
TREES = {
    543: (-1032.22, 287.54),
    4603: (-1019.9, 285.1),
    8677: (-971.34, 288.45),
}
X = bank.STAIR_X
TOE = bank.STAIR_Y
RISE = bank.STEP_RISE
RUN = bank.STEP_RUN
BASE = bank.APRON_BED + bank.PAVING
WHITE = "f0ece1"
DARK = "343539"
STEEL = "70787d"
RED = "b04232"
GOLD = "f4bf21"


# In a direct indoor start the chase camera sits behind the ceiling beam.
# Use the game's camera toggle once. After that the player owns the view.
INDOOR_VIEW = """<script>
(() => {
  if (!/^#huashan\\.(parcel|truck|driver|dock|bay|locker|sorting|shelves|outward|yto|jd|glass|oversize|checkout|arcade9|grade|bank|apron|bend|return|parking9|lakegate|lowercourt|sheds|shedtop|shedstairs|shedwalk|shedlake|upperwalk|lowsteps|westgarden)$/.test(location.hash)) return
  const start = location.hash
  const observer = new MutationObserver(() => {
    const camera = document.querySelector('#quick button[data-action="camera"]')
    if (!camera) return
    observer.disconnect()
    if (location.hash === start && camera.title === '切换第一人称') camera.click()
    // A straight chase view at the dock hits the eave and ends up inside
    // the cargo box. On a camera toggle here, start beside the truck.
    const button = () => document.querySelector('#quick button[data-action="camera"]')
    let last = button()?.title
    let sideView = false
    new MutationObserver(() => {
      const title = button()?.title
      if (!title || last === title) return
      last = title
      const g = window.wushan
      if (!g?.data) return
      const { actor, vehicles } = g.data().state
      const id = actor.riding
      if (id !== 'fleet.parcel42') { sideView = false; return }
      const { yaw, speed } = vehicles[id]
      if (title === '切换第三人称') {
        if (sideView) g.command({ type: 'look', yaw, pitch: -.15 })
        sideView = false
        return
      }
      const p = g.fleet().items.find(v => v.id === id)?.position
      if (p && Math.abs(speed) < .1 && Math.abs(Math.sin(yaw)) < .16 &&
          Math.cos(yaw) > 0 && Math.abs(p[0] + 994.741) < 3 && Math.abs(p[2] + 287.12) < .65) {
        sideView = true
        g.command({ type: 'look', yaw: yaw - 1.36, pitch: -.26 })
      }
    }).observe(document.body, { childList: true, subtree: true, attributeFilter: ['title'] })
  })
  observer.observe(document.body, { childList: true, subtree: true })
})()
</script>"""


def indoor_view(html):
    marker = '<script src="./engine.'
    if html.count(marker) != 1:
        raise ValueError("引擎入口不唯一")
    if INDOOR_VIEW in html:
        return html
    return html.replace(marker, INDOOR_VIEW + marker, 1)


def stairs():
    y = TOE
    for j in range(bank.STEP_COUNT):
        rest = (j + 1) % bank.STEPS_PER_FLIGHT == 0 and j + 1 < bank.STEP_COUNT
        end = y + RUN + (bank.STEP_LANDING if rest else 0)
        yield y, end, BASE + (j + 1) * RISE
        y = end


def grade(g, change):
    """Excavate the north frontage. Keep the spur to the existing No.9 door."""
    # Remove the displaced fine relief on the new flat floor and walk.
    for i in list(g.fine):
        x = i % 6401 * 0.5 - 1600
        y = 1152 - i // 6401 * 0.5
        if (
            -1036 <= x <= -978
            and 272 <= y <= 288
            or -978 < x <= -945.5
            and 279 <= y <= 287.5
            or -1022 <= x <= -975
            and 286 <= y <= 300
            or -988 <= x <= -986
            and 300 < y <= 310
        ):
            del g.fine[i]
    # The old north bank passed through the floor and the stair stringers.
    # Set half-metre samples before overlapping road masks claim this strip.
    for i in range(-1956, -1890):
        x = i / 2
        for j in range(558 if x < bank.PARK_FLIGHTS[0][0] else 564, 576):
            y = j / 2
            h = bank.landing(x) if y <= 284 or x >= -966 else bank.bed(x, y)
            if 283 <= y <= 285.5 and any(
                a - 0.2 <= x <= a + n * bank.PARK_RUN + 0.2
                for a, n, _, _ in bank.PARK_FLIGHTS
            ):
                h -= 0.10
            change(x, y, h, 1)
    # Cut the floor under the marked entrance and the whole locker return.
    for x in range(-1034, -977, 2):
        for y in range(272, 286, 2):
            edge = bank.bed(x, 284) if x >= bank.APPROACH else 0.84
            # Keep the tiled return below the last locker, even at its side.
            length = 2 if -1026 <= x < bank.TILE_END else 4
            change(x, y, 0.84 + (edge - 0.84) * bank.limit((y - 280) / length), 1)
    for y in (286, 288):
        change(-1036, y, 0.24, 1)
    for x in range(-1016, -987, 2):
        change(x, TOE, bank.foot(x), 1)
    # Draw both sides of the stair from the same tread profile, through
    # the last landing. Do not clip the upper lawn at the old road mask.
    for i in range(-1976, -1961):
        x = i / 2
        for j in range(600, 626):
            y = j / 2
            fade = 1 - bank.ease((y - 310) / 2.5)
            change(x, y, bank.stair_side(x, y), fade)
    bank.reshape(change)


def refit(chunks, s):
    # Stop the original balcony uprights at the underside of the slab.
    buf = bytearray(chunks[8])
    for i, (x, h, z) in enumerate(struct.iter_unpack("<3f", chunks[8])):
        if -1032.6 < x < -976.1 and 284.06 < -z < 284.26 and h < 3.94:
            struct.pack_into("<f", buf, 12 * i + 4, 3.94)
    chunks[8] = buf
    # The old footway was baked into the road primitive. Reseat its edges
    # below the replacement paving while keeping both unedited junctions.
    for slot in (0, 5):
        buf = bytearray(chunks[slot * 4])
        for i, (x, h, z) in enumerate(struct.iter_unpack("<3f", buf)):
            if slot == 5 and lakeside.inside(x, -z):
                struct.pack_into("<f", buf, i * 12 + 4, min(h, s.ground(x, -z) - 1.25))
                continue
            if -1038 < x < -984 and 284.5 < -z < 301.15 and h < 5.9:
                target = s.ground(x, -z)
                if slot == 5:
                    target -= 1.2
                elif x < -1023 and -z > 294 or x > -985.8 or -z < 285.5:
                    continue
                else:
                    target += 0.032
                struct.pack_into("<f", buf, i * 12 + 4, target)
        chunks[slot * 4] = buf


def solid(s, p, size, c, angle=0):
    s.box(p, size, c, angle)
    s.barriers.append((p, size, angle))


def patch(s, x0, x1, y0, y1, col, lift=0.092, step=1, walk=True):
    def cuts(a, b):
        n = math.ceil((b - a) / step)
        return [a + (b - a) * i / n for i in range(n + 1)]

    for a, b in pairwise(cuts(x0, x1)):
        for u, v in pairwise(cuts(y0, y1)):
            q = [
                (x, y, s.ground(x, y) + lift)
                for x, y in ((a, u), (b, u), (b, v), (a, v))
            ]
            if walk and hasattr(s, "junction") and v >= 289:
                for face in s.junction.margin(s, q):
                    s.mesh(face, [(0, 1, 2)], col)
                    s.paving.append(face)
                continue
            s.mesh(q, [(0, 1, 2), (0, 2, 3)], col)
            if walk:
                s.paving.extend([(q[0], q[1], q[2]), (q[0], q[2], q[3])])


PARK_START = bank.PARK_FLIGHTS[0][0]
PARK_INNER = 283.27
PARK_OUTER = 285.53


def tiled_landing(s, a, b, c, d, top, color):
    """The collision slab and the scoring on its surface share one level."""
    mid = (a + b) / 2, (c + d) / 2
    s.box((*mid, top - 0.19), (b - a, d - c, 0.38), color)
    s.step((a, c, top), (b, c, top), (b, d, top), (a, d, top))
    for j in range(1, math.ceil((b - a) / 0.6)):
        s.box((a + j * 0.6, mid[1], top + 0.001), (0.006, d - c, 0.004), "b9b09f")
    for j in range(1, math.ceil((d - c) / 0.6)):
        s.box((mid[0], d - j * 0.6, top + 0.001), (b - a, 0.006, 0.004), "bbb1a4")


def parking_stairs(s):
    """Two wall-side flights, with an open landing to the car park."""
    mid = (PARK_INNER + PARK_OUTER) / 2
    width = PARK_OUTER - PARK_INNER
    for flight, (start, n, low, top) in enumerate(bank.PARK_FLIGHTS):
        rise = (top - low) / n
        end = start + n * bank.PARK_RUN
        for i in range(n):
            a = start + i * bank.PARK_RUN
            b = a + bank.PARK_RUN
            h = top if i + 1 == n else low + rise * (i + 1)
            s.box(
                ((a + b) / 2, mid, h - 0.223), (bank.PARK_RUN, width, 0.446), "c8bfae"
            )
            s.box((a + 0.024, mid, h + 0.002), (0.046, width, 0.008), "f4e9d3")
            s.box((a - 0.002, mid, h - 0.018), (0.006, width, 0.016), "a59a87")
            s.step(
                (a, PARK_INNER, h),
                (b, PARK_INNER, h),
                (b, PARK_OUTER, h),
                (a, PARK_OUTER, h),
            )
        # Solid sloping cheeks against the facade and the paved shoulder.
        # Continue their caps for the full run, without gaps at individual steps.
        for y0, y1 in ((282.92, PARK_INNER), (PARK_OUTER, PARK_OUTER + 0.16)):
            s.mesh(
                [
                    (x, y, h + dz)
                    for dz in (-0.33, 0.246)
                    for x, y, h in (
                        (start, y0, low),
                        (end, y0, top),
                        (end, y1, top),
                        (start, y1, low),
                    )
                ],
                [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
                "ada594",
            )
            s.beam(
                (start, (y0 + y1) / 2, low + 0.25),
                (end, (y0 + y1) / 2, top + 0.25),
                y1 - y0,
                0.033,
                "e8dfce",
            )
        # The paved band outside the cheek follows the rise, without a
        # second diagonal slab intersecting the level stair surfaces.
        for y0, y1 in ((PARK_OUTER + 0.16, 286.65), (286.65, 287.5)):
            q = [(start, y0, low), (end, y0, top), (end, y1, top), (start, y1, low)]
            s.mesh(q, [(0, 1, 2, 3)], PAVERS)
            s.paving.extend(((q[0], q[1], q[2]), (q[0], q[2], q[3])))
        next_start = (
            bank.PARK_FLIGHTS[flight + 1][0]
            if flight + 1 < len(bank.PARK_FLIGHTS)
            else -945.76
        )
        if hasattr(s, "junction"):
            next_start = min(next_start, -958.0)
        tiled_landing(s, end, next_start, 282.92, 287.5, top, "d5cbbc")
    for i in range(1 if hasattr(s, "junction") else 12):
        s.box((-958.15 + i, 285.92, 4.416), (0.04, 2.95, 0.005), "e8d49a")
    # Seal the outer edge to the first row of the terrain-following paving.
    cuts = {PARK_START, -945.76, *(i / 2 for i in range(-1932, -1891))}
    for start, n, _, _ in bank.PARK_FLIGHTS:
        cuts.update((start, start + n * bank.PARK_RUN))
    for a, b in pairwise(sorted(cuts)):
        if hasattr(s, "junction") and a >= -958:
            continue
        q = [
            (a, 287.5, bank.landing(a) + 0.08),
            (b, 287.5, bank.landing(b) + 0.08),
            (b, 288, s.ground(b, 288) + bank.PAVING),
            (a, 288, s.ground(a, 288) + bank.PAVING),
        ]
        s.mesh(q, [(0, 1, 2), (0, 2, 3)], PAVERS)
        s.paving.extend(((q[0], q[1], q[2]), (q[0], q[2], q[3])))


def recessed_arcade(s):
    """The covered ground floor continues east of the last YTO cabinet."""
    mid = (END + PARK_START) / 2
    length = PARK_START - END
    tiled_landing(s, END, PARK_START, 279.22, 284.02, EXIT_TOP, "f1e8d9")
    # End the cabinet return at its face, leaving access along the deck.
    solid(s, (END - 0.066, 280.974, 2.539), (0.132, 3.644, 2.388), "e9e4da")
    solid(s, (mid, 279.20, 2.539), (length, 0.16, 2.388), "e4dbce")
    solid(s, (PARK_START - 0.077, 281.102, 2.539), (0.154, 3.68, 2.388), "e6dfcf")
    s.box((mid, 281.663, 3.853), (length, 5.23, 0.24), "e5dfd3")
    s.box((mid, 284.212, 3.86), (length, 0.15, 0.224), "f8f4ea")
    s.box((mid, 284.236, 3.734), (length, 0.10, 0.034), "aeb2a5")
    s.box((mid, 282.886, 3.615), (length, 0.26, 0.23), "eeeae1")
    s.barriers.append(((mid, 284.166, 4.393), (length, 0.246, 1.335), 0))
    # Recess the backs of the rows. Keep an uninterrupted aisle past
    # the columns and leave the end by the bottom step free of parcels.
    rng = Random(944)
    for x in (-974.12, -970.22):
        solid(s, (x, 282.65, 2.539), (0.328, 0.366, 2.388), "f8f4eb")
        s.box((x, 282.65, 1.427), (0.348, 0.386, 0.164), "b7ad9b")
        for i in range(1, 12):
            s.box((x, 282.65, 1.49 + i * 0.18), (0.33, 0.368, 0.005), "c8c3b8")
        s.box((x, 281.18, 3.648), (0.298, 3.72, 0.17), "eee9da")
    for k, x in enumerate((-976.075, -972.17, -968.285)):
        for y in (280.85, 283.56):
            s.box((x, y, 3.658), (1.69, 0.183, 0.112), "d8d8d4")
            s.box((x, y, 3.594), (1.63, 0.147, 0.022), "fffef0")
        for j in (-1, 1):
            sorting.rack(
                s,
                rng,
                x + 0.812 * j,
                279.64,
                1.598,
                sorting.NORTH,
                "mixed" if k == 1 else "large",
            )
        # Short return shelves outline the sides of each open bay.
        if k < 2:
            sorting.rack(s, rng, x - 1.53, 280.96, 1.81, sorting.EAST, "mixed")
            sorting.rack(s, rng, x + 1.53, 280.96, 1.81, sorting.WEST, "boxes")
        else:
            sorting.rack(s, rng, x + 1.53, 280.82, 1.56, sorting.WEST, "mixed")

    # Match the seam at the old platform exactly, instead of letting
    # coarse triangles from the original hill span the two surfaces.
    def level(x, y):
        if y == 284.02 or x == PARK_START and y <= 287.5:
            return EXIT_TOP
        return s.ground(x, y) + bank.PAVING

    xs = [i / 2 for i in range(-1956, -1932)] + [PARK_START]
    ys = [284.02] + [j / 2 for j in range(569, 577)]
    for a, b in pairwise(xs):
        for c, d in pairwise(ys):
            q = [(x, y, level(x, y)) for x, y in ((a, c), (b, c), (b, d), (a, d))]
            s.mesh(q, [(0, 1, 2), (0, 2, 3)], PAVERS)
            s.paving.extend(((q[0], q[1], q[2]), (q[0], q[2], q[3])))


def court(s):
    s.paving = []
    lakeside.build(s)
    for x in range(-1016, -1006, 2):
        for y in range(282, 286 if x >= -1008 else 290, 2):
            col = (
                "bab8b2"
                if x >= bank.TILE_END
                else ("cebba7", "d4c5b4", "d6c8b8")[(x + y // 2) % 3]
            )
            patch(s, x, x + 2, y, y + 2, col, bank.PAVING, step=0.5)
    # Continue the tiled apron under the full eastward run of lockers.
    patch(s, -992, -978, 284, 286, "bab8b2", bank.PAVING, step=0.5)
    patch(s, -1006, -992, 284, 286, "bab8b2", bank.PAVING, step=0.5)
    recessed_arcade(s)
    parking_stairs(s)
    bank.paving(s)
    # Fine grout, contrasting tile bands and parking marks.
    for i in range(40, 55):
        x = -1032 + i * 0.4
        edge = 289.43 if x >= bank.WEST_WALL else 290
        for v in (284, 286, 288):
            patch(
                s,
                x,
                x + (0.064 if i % 10 == 0 else 0.012),
                v,
                min(v + 2, edge),
                "a76c5a" if i % 10 == 0 else "a99785",
                0.103,
                2,
                False,
            )
    for i in range(14):
        y = 284 + i * 0.4
        patch(s, -1016, bank.TILE_END, y, y + 0.014, "a99b89", 0.105, 2, False)
    patch(s, -993.1, -978.1, 284.04, 284.474, "8e8d87", 0.103, 0.5, False)
    for i in range(9):
        x = -1004 + i * 0.88
        patch(s, x, x + 0.051, 286.48, 288.41, "d8a443", bank.PAVING + 0.006, 1, False)
    patch(s, -1004, -996, 288.42, 288.51, "ecc052", bank.PAVING + 0.006, 1, False)
    for x, y in [(-1032, 290.5), (-1022, 290)]:
        s.cylinder((x, y, s.ground(x, y) + 0.109), 0.32, 0.024, "505157", 16)
    for x, y in TREES.values():
        h = s.ground(x, y)
        s.cylinder((x, y, h + 0.09), 0.72, 0.32, "a59c8c", 16)
        s.cylinder((x, y, h + 0.25), 0.635, 0.032, "634e3e", 16)
    for j in range(12):
        x = -995 + j * 0.581
        patch(s, x, x + 0.012, 284.475, 287.47, "a6a39c", 0.088, 0.5, False)
    for j in range(2):
        y = 283.4 + 2.297 * j
        patch(s, -996, -978, y, y + 0.011, "999994", 0.104, 0.5, False)
    for x in range(-1016, -988, 2):
        a = (x, 300, s.ground(x, 300) + 0.09)
        end = min(x + 2, -988.4)
        b = (end, 300, s.ground(end, 300) + 0.09)
        s.mesh([a, b, (end, 301.1, b[2]), (x, 301.1, a[2])], [(0, 1, 2, 3)], "c3b5a6")

    ten.build(s)
    # Continue the exposed gable to the low landing, below the upper wall.
    foot = BASE - 0.1
    solid(
        s, (-988.548, 305.432, (5.657 + foot) / 2), (0.167, 9.434, 5.657 - foot), "b97d69"
    )
    s.box((-988.454, 305.432, 5.472), (0.091, 9.434, 0.218), "ece3ce")
    s.box((-988.432, 300.845, (5.12 + foot) / 2), (0.057, 0.464, 5.12 - foot), "eee8d8")
    # Stepped shortcut beside the gable. A continuous bypass remains south.
    for y, end, h in stairs():
        s.box((X, (y + end) / 2, h - 0.245), (2.06, end - y, 0.49), "bdb4a5")
        s.box((X, y + 0.028, h + 0.004), (2.06, 0.054, 0.012), "eadcc4")
        s.step(
            (X - 1.03, y, h), (X + 1.03, y, h), (X + 1.03, end, h), (X - 1.03, end, h)
        )
    # Closed stringers meet the nosings continuously. Keep the two
    # resting sections level, with no exposed seam below either cap.
    for flight in range(3):
        run = bank.STEPS_PER_FLIGHT * RUN
        start = TOE + flight * (run + bank.STEP_LANDING)
        stop = start + run
        low = BASE + flight * bank.STEPS_PER_FLIGHT * RISE
        high = low + bank.STEPS_PER_FLIGHT * RISE
        sections = [(start, stop, low, high)]
        if flight < 2:
            sections.append((stop, stop + bank.STEP_LANDING, high, high))
        for side in (-1, 1):
            x = X + side * 1.105
            for a, b, lo, hi in sections:
                corners = [
                    (x - 0.075, a, lo),
                    (x + 0.075, a, lo),
                    (x + 0.075, b, hi),
                    (x - 0.075, b, hi),
                ]
                s.mesh(
                    [(u, v, h + dz) for dz in (-0.34, 0.239) for u, v, h in corners],
                    [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
                    "a49987",
                )
                s.mesh(
                    [(u, v, h + 0.239) for u, v, h in corners], [(0, 1, 2, 3)], "d7cdbc"
                )
    patch(s, -988.5, -985, bank.STAIR_END, 314, "c5b9a6", bank.PAVING, 0.5)
    patch(s, -988.5, X - 1.03, TOE, bank.STAIR_END, "b1a594", bank.PAVING, 0.5, False)
    # The strip beside the stairs must share every half-metre vertex
    # with the apron. Spanning a grid corner here opens a slit in the turf.
    for a, b in ((X + 1.03, -986), (-986, -981)):
        patch(s, a, b, TOE, bank.STAIR_END, bank.TURF, bank.PAVING, 0.5, False)


# 614119148 north face runs from x=-1032.602 to x=-945.664.
# The shop occupies the middle of the north wing, below the existing
# dormitory. The original south facade at 269.865 stays intact.
FRONT = 282.922
BACK = sorting.REAR_Y
START, END = -1018.602, -978.1


def open_front(doc, chunks):
    """Remove the two full-width triangles closing the ground floor."""
    if doc["nodes"][2]["name"] != "hscourts-614119148-1":
        raise ValueError("华山9栋外墙分组变化")
    pts = list(struct.iter_unpack("<3f", chunks[8]))
    indices = chunks[11]
    keep = bytearray()
    for i, face in enumerate(struct.iter_unpack("<3H", indices)):
        q = [pts[j] for j in face]
        if (
            all(abs(z + FRONT) < 0.003 and 1.98 < h < 3.96 for x, h, z in q)
            and min(v[0] for v in q) < -1032
            and max(v[0] for v in q) > -946
        ):
            continue
        keep.extend(indices[6 * i : 6 * i + 6])
    if len(indices) - len(keep) != 12:
        raise ValueError("9栋首层外墙切口与底图不一致")
    chunks[11] = keep
    doc["accessors"][11]["count"] = len(keep) // 2
    doc["nodes"][2]["extras"]["sourceSpans"][0][1] = len(keep) // 6
    return -2


def contacts(placement, s):
    # A pair of map triangles spans the entire north elevation. Restore
    # the closed part to the east as well as the storeys above the opening.
    for tile, n in [("-32.-9", 26), ("-31.-9", 36)]:
        key = "surface.wall-ground." + tile
        record = next((r for r in placement["physical"] if r["id"] == key), None)
        if record is None:
            record = {"id": key, "faces": n, "drop": []}
            placement["physical"].append(record)
        if record["faces"] != n or any(a == 0 for a, b in record["drop"]):
            raise ValueError("9栋首层碰撞分片有变")
        record["drop"].insert(0, [0, 1])
    west, east = -1032.602, -945.664
    solid(
        s,
        ((west + START) / 2, FRONT - 0.063, 2.2),
        (START - west, 0.126, 3.5),
        "ad7160",
    )
    s.barriers.append(
        (((east - 1032.602) / 2, FRONT, 11.69), (east + 1032.602, 0.11, 15.75), 0)
    )
    solid(
        s,
        ((PARK_START + east) / 2, FRONT - 0.063, 2.2),
        (east - PARK_START, 0.126, 3.5),
        "ad7160",
    )


def shell(s):
    # Tie the ceiling directly to the native slab and close the exposed
    # returns inside the original footprint. No separate upper building.
    # One continuous slab over the counter and the locker return.
    # Keep the L-shaped notch to the east of the sorting room.
    s.box((-1002.33, 276.7825, 3.853), (32.53, 7.763, 0.24), "e4e0d6")
    s.box((-998.35, 282.419, 3.853), (40.49, 3.51, 0.24), "e4e0d6")
    # Let the follow camera stop outside the gallery edge above the shop.
    s.barriers.append(((-998.35, 284.166, 4.393), (40.5, 0.246, 1.335), 0))
    # Tuck the return under the gallery tile and behind its continuous fascia.
    s.box((-998.35, 284.203, 3.858), (40.50, 0.142, 0.214), "f7f2e5")
    s.box((-998.35, 284.216, 3.739), (40.50, 0.12, 0.047), "9e988f")
    solid(s, (-1000.61, BACK, 2.197), (35.88, 0.15, 3.19), "e4dbce")
    solid(s, (-1018.49, 277.96, 2.212), (0.176, 9.92, 3.18), "e9e0cc")
    solid(
        s, (-982.74, (BACK + 281.94) / 2, 2.212), (0.176, 281.94 - BACK, 3.18), "e9e0cc"
    )
    # Only the sorting room has a solid street wall. The JD counter
    # shares the entire open shopfront with the SF counter.
    jamb = sorting.JAMB_X
    solid(s, ((jamb + END) / 2, 281.992, 2.212), (END - jamb, 0.104, 3.18), "e9e0cc")
    s.box(
        (-984.404, (BACK + 280.664) / 2, 3.853),
        (3.328, 280.664 - BACK, 0.234),
        "edece3",
    )
    # Storage behind the display panels is separated from the public aisle.
    solid(s, (-1008.76, 278.94, 2.354), (19.35, 0.115, 2.84), "e4dbce")
    solid(
        s, (-999.12, (BACK + 281.93) / 2, 2.354), (0.113, 281.93 - BACK, 2.84), "e4dbce"
    )
    # The outboard strip is over the locker walk, not over the street.
    for j in range(9):
        x = -992.51 + 1.624 * j
        s.box((x, 283.405, 3.568), (1.32, 0.224, 0.13), "ecede9")
        s.box((x, 283.405, 3.497), (1.283, 0.184, 0.024), "ffffff")


EXIT_TOP = bank.ARCADE_TOP
LOCKER_TOP = 0.895
MIDDLE_TREAD = (EXIT_TOP + LOCKER_TOP) / 2


def platform(s):
    # Clip 4, 64–70 s. One continuous apron faces the truck, with no
    # front stair. The walk turns along the lockers towards rising grade.
    for a, b, c, d, h in [
        (-1018.46, -999.48, 279, 284.02, LOCKER_TOP),
        (-999.48, -999.12, 279, 284.02, MIDDLE_TREAD),
        (-999.12, -982.74, BACK, 284.02, EXIT_TOP),
        (-982.74, -978.1, 281.94, 284.02, EXIT_TOP),
    ]:
        s.box(
            ((a + b) / 2, (c + d) / 2, (h + 0.10) / 2),
            (b - a, d - c, h - 0.10),
            "f1e8d9",
        )
        s.step((a, c, h), (b, c, h), (b, d, h), (a, d, h))
        for j in range(math.ceil((b - a) / 0.6)):
            s.box(
                (a + 0.6 * j, (c + d) / 2, h + 0.001), (0.004, d - c, 0.005), "c4bda9"
            )
        for j in range(math.ceil((d - c) / 0.6)):
            s.box(
                ((a + b) / 2, c + 0.6 * j, h + 0.001), (b - a, 0.004, 0.005), "c4bda9"
            )
    a, b = -999.12, -978.1
    # The light coping and recessed joint continue past the grille and
    # both west cabinets. No ramp up the vertical face of the platform.
    left, right = -1018.46, -999.48
    for z, depth, height, color in (
        (LOCKER_TOP - 0.024, 0.028, 0.048, "e5dfd3"),
        (LOCKER_TOP - 0.057, 0.01, 0.018, "86776b"),
    ):
        s.box(
            ((left + right) / 2, 284.02 + depth / 2, z),
            (right - left, depth, height),
            color,
        )
    # Only the vertical loading face is solid here. Leave the sloping
    # approach and the continuous walking surface above it unobstructed.
    stop = -990.0
    s.barriers.append((((a + stop) / 2, 283.959, 0.726), (stop - a, 0.138, 1.212), 0))
    s.box(((a + b) / 2, 284.022, 0.732), (b - a, 0.013, 1.19), "74554a")
    s.box(((a + b) / 2, 284.035, 1.309), (b - a, 0.046, 0.071), "eae1ce")
    for i in range(1, 6):
        s.box(
            ((a + b) / 2, 284.032, 1.305 - 0.194 * i), (b - a, 0.009, 0.008), "644f49"
        )
    # Dark edge strip and narrow threshold in front of the white return.
    s.box(((a + b) / 2, 283.838, 1.351), (b - a, 0.057, 0.008), "d4cbba")
    s.box(
        ((-996.108 + sorting.JAMB_X) / 2, 282.34, 1.352),
        (sorting.JAMB_X + 996.108, 0.056, 0.01),
        "f9f5e9",
    )
    for x, h in [(-999.48, MIDDLE_TREAD), (-999.12, EXIT_TOP)]:
        s.box((x + 0.02, 282.657, h), (0.04, 2.71, 0.01), "ede4d4")


def printed_panel(s, y, layers):
    """Resolve poster colours in the model, with one face per visible patch."""
    visible = []
    for x, z, w, h, col in layers:
        left, right = x - w / 2, x + w / 2
        bottom, top = z - h / 2, z + h / 2
        retained = []
        for a, b, c, d, ink in visible:
            u, v, p, q = max(left, a), min(right, b), max(bottom, c), min(top, d)
            if u >= v or p >= q:
                retained.append((a, b, c, d, ink))
            else:
                for i, j, k, l in [
                    (a, u, c, d),
                    (v, b, c, d),
                    (u, v, c, p),
                    (u, v, q, d),
                ]:
                    if j - i > 0.0001 and l - k > 0.0001:
                        retained.append((i, j, k, l, ink))
        visible = retained + [(left, right, bottom, top, col)]
    for a, b, c, d, ink in visible:
        z1, z2 = LOCKER_TOP + c, LOCKER_TOP + d
        s.mesh([(a, y, z1), (a, y, z2), (b, y, z2), (b, y, z1)], [(0, 1, 2, 3)], ink)


def arcade(s):
    for v in (279.84, 282.56):
        s.box((-1006, v, 3.581), (24.9, 0.082, 0.08), "868483")
        for j in range(10 if v > 282 else 8):
            s.box((-1017.27 + 2.5 * j, v, 3.49), (1.67, 0.158, 0.09), "fffceb")
    # West lockers, yellow lockers and YTO share one front datum. The
    # terminal bezels project a few centimetres beyond the hinged leaves.
    face = yto.Y - 0.015
    back = yto.Y - yto.DEPTH

    def case(x, width, height, color):
        depth = yto.DEPTH - 0.046
        # The metal uprights and cap enclose the case. The side of the
        # inner carcass must not share their visible outer plane.
        mid = (x, back + depth / 2, LOCKER_TOP + height / 2)
        s.box(mid, (width - 0.041, depth, height - 0.076), color)
        s.barriers.append((mid, (width, depth, height), 0))
        s.box(
            (x, (face + back) / 2, LOCKER_TOP + 0.043),
            (width + 0.006, face - back - 0.019, 0.086),
            "54575b",
        )
        s.box(
            (x, (face + back) / 2, LOCKER_TOP + height - 0.028),
            (width + 0.01, face - back - 0.016, 0.056),
            "d0d1cd",
        )
        for side in (-1, 1):
            xx = x + side * (width / 2 - 0.012)
            s.box(
                (xx, (back + face) / 2, LOCKER_TOP + height / 2),
                (0.024, face - back - 0.012, height - 0.04),
                "a2aeb5",
            )
            s.box(
                (xx + side * 0.013, back + 0.052, LOCKER_TOP + height / 2),
                (0.003, 0.009, height - 0.119),
                "687580",
            )
            for z in (0.193, 0.264, 0.335):
                for k in range(5):
                    s.box(
                        (xx + side * 0.014, back + 0.142 + k * 0.067, LOCKER_TOP + z),
                        (0.005, 0.044, 0.018),
                        "525c64",
                    )

    # The fourth clip passes a tiled service return and a recessed
    # opening before the steel gate. Keep the public walk clear.
    pier = sorting.Front(s, -1007.414, face - 0.386)
    mid = (LOCKER_TOP + 3.707) / 2
    pier.block(0, 0, mid, 0.69, 0.731, 3.707 - LOCKER_TOP)
    pier.box(0, 0, mid, 0.69, 0.731, 3.707 - LOCKER_TOP, "eeeae0")
    for j in range(22):
        z = LOCKER_TOP + 0.126 * (1 + j)
        pier.box(0, 0, z, 0.694, 0.734, 0.005, "b8b6af")
    for j in range(-2, 3):
        pier.box(j * 0.126, 0.367, mid, 0.004, 0.005, 2.797, "bdbab1")
    pier.box(0, 0.38, 2.77, 0.436, 0.029, 0.151, "4078ac")
    pier.label("自助取件", 0, 0.398, 2.77, 0.075, "f8fcff")
    # The magenta notice is at waist height. The gray waste basket
    # sits against the shutter, outside the strip used by the player.
    pier.box(0, 0.413, 1.881, 0.462, 0.063, 0.756, "a82d7d")
    sorting.notices(pier, 0, 0.448, 1.874, 0.43, 0.688, "bb508d")
    pier.panel(0, 0.454, 1.821, 0.398, 0.501, "fffbea")
    for u in (-0.096, 0.096):
        for i in range(7):
            for k in range(7):
                if (i * k + i + 3 * k) % 7 < 3:
                    pier.panel(
                        u + (i - 3) * 0.02,
                        0.457,
                        1.79 + (k - 3) * 0.02,
                        0.018,
                        0.018,
                        "493455",
                    )
    for u in (-0.176, 0.176):
        pier.box(u, 0.446, 1.204, 0.014, 0.021, 0.616, "686569")
    for z, r, h, color in [
        (0.266, 0.195, 0.532, "aeaaa2"),
        (0.497, 0.209, 0.097, "ecebe4"),
        (0.543, 0.22, 0.036, "cecdc2"),
        (0.566, 0.185, 0.013, "65645c"),
    ]:
        s.cylinder((-1005.55, face + 0.245, LOCKER_TOP + z), r, h, color, 18)
    # Conduit and soffit are seen edge-on along the locker walk.
    for y, z, d, color in [
        (282.846, 3.61, 0.087, "a6a59f"),
        (283.145, 3.64, 0.045, "c5bfb1"),
        (283.202, 3.64, 0.027, "65676b"),
    ]:
        s.box((-1008.94, y, z), (18.79, d, d), color)
        for i in range(9):
            s.box((-1017.18 + i * 2.04, y, z), (0.062, d + 0.015, d + 0.014), "817e79")
    for j, (x, c, ink) in enumerate(
        [(-1015.51, "41568c", "fff9e4"), (-1010.32, "c5dce6", "24364b")]
    ):
        y = face - 0.122
        case(x, 5.04, 2.275, c)
        s.box((x, face - 0.022, LOCKER_TOP + 1.137), (4.988, 0.029, 2.11), c)
        for h in (LOCKER_TOP + 0.091, LOCKER_TOP + 2.195):
            s.box((x, y + 0.124, h), (5.04, 0.025, 0.075), "cf4936")
        u = x + 1.49
        artwork = [
            (u, 1.128, 1.97, 1.905, "a3c2cf"),
            (u, 0.623, 1.97, 0.807, "8c9d71"),
            (u, 0.981, 1.73, 0.63, "a75c47"),
            (u + 0.36, 1.981, 1.27, 0.278, "bf4838"),
            (u + 0.29, 0.316, 1.39, 0.177, "c34334"),
        ]
        for k in range(3):
            artwork.append((u, 0.775 + k * 0.197, 1.81, 0.05, "eee1c8"))
            for col in range(8):
                artwork.append(
                    (u - 0.737 + 0.208 * col, 0.859 + k * 0.197, 0.128, 0.092, "455863")
                )
        printed_panel(s, face + 0.004, artwork)
        sorting.label(
            s, "校圆通快递柜", x - 1.119, face + 0.023, LOCKER_TOP + 1.496, 0.338, ink
        )
        sorting.label(
            s, "自助取件", x - 1.119, face + 0.023, LOCKER_TOP + 0.901, 0.31, ink
        )
        for side in (-1, 1):
            s.box(
                (x - 0.98 + side * 0.99, y + 0.078, LOCKER_TOP + 0.901),
                (0.298, 0.015, 0.024),
                ink,
            )
        for k in range(1, 12):
            s.box(
                (x - 2.52 + k * 0.42, y + 0.133, LOCKER_TOP + 1.138),
                (0.006, 0.007, 2.002),
                "5b7587" if j else "2f4977",
            )
        for k in range(1, 8):
            s.box(
                (x, y + 0.133, LOCKER_TOP + 0.132 + k * 0.252),
                (5.023, 0.006, 0.006),
                "5b7587" if j else "2f4977",
            )
        s.box(
            (x + 0.215, y + 0.129, LOCKER_TOP + 1.252), (0.395, 0.072, 0.668), "304e7d"
        )
        s.box(
            (x + 0.215, y + 0.171, LOCKER_TOP + 1.329), (0.303, 0.028, 0.288), "232d40"
        )
        s.box(
            (x + 0.215, y + 0.194, LOCKER_TOP + 1.338), (0.254, 0.021, 0.209), "e0ecf9"
        )
        s.box(
            (x + 0.215, y + 0.179, LOCKER_TOP + 1.043), (0.176, 0.021, 0.048), "212b36"
        )
        sorting.label(
            s,
            "华南农业大学",
            u + 0.381,
            face + 0.023,
            LOCKER_TOP + 1.981,
            0.133,
            "fff5e4",
        )
    # Close the backs of the fitted units into the original masonry.
    solid(s, (-1012.929, back - 0.067, 2.293), (10.856, 0.128, 2.796), "ebe4d8")
    # Continuous backing from the yellow doors behind the outside rack.
    # Leave its east side open so the RR alcove can be entered.
    corner = sorting.RETURN_X
    solid(
        s,
        ((-1006.0245 + corner) / 2, back - 0.067, 2.314),
        (corner + 1006.0245, 0.128, 2.838),
        "efe9df",
    )
    # The storage partition sits behind the recessed RR shelves.
    solid(s, (-997.585, 279.55, 2.539), (2.96, 0.13, 2.388), "e4dbce")
    # Linear luminaires and ductwork on the soffit, no vertical hangers.
    s.box((-1005.9, 281.14, 3.536), (25.1, 0.472, 0.245), "747573")
    s.box((-1005.9, 281.14, 3.403), (25.1, 0.42, 0.032), "a2a39d")
    for i in range(12):
        s.box((-1017.44 + 2.08 * i, 281.14, 3.402), (0.037, 0.45, 0.044), "535654")
    # Sliding steel grille between the second poster and the locker bank.
    for k in range(13):
        x = -1006.02 + 0.099 * k
        s.box((x, face - 0.021, LOCKER_TOP + 1.185), (0.024, 0.048, 2.32), "737673")
    for z in (
        LOCKER_TOP + 0.075,
        LOCKER_TOP + 0.675,
        LOCKER_TOP + 1.295,
        LOCKER_TOP + 2.305,
    ):
        s.box((-1005.43, face - 0.012, z), (1.23, 0.072, 0.042), "8f918d")
    solid(
        s,
        (-1005.405, back + 0.241, LOCKER_TOP + 1.144),
        (1.236, 0.482, 2.288),
        "5b5f62",
    )
    case(-1002.182, 5.113, 2.346, "514d3f")
    for i in range(15):
        x = -1005.803 + i * 0.426
        if i < 3:
            continue
        if i in (6, 11):
            s.box((x, face - 0.023, LOCKER_TOP + 1.165), (0.398, 0.071, 2.19), "d9a71d")
            s.box((x, face + 0.006, LOCKER_TOP + 1.285), (0.34, 0.052, 0.558), DARK)
            s.box(
                (x, face + 0.041, LOCKER_TOP + 1.333), (0.286, 0.025, 0.328), "8fbad0"
            )
            s.box(
                (x, face + 0.041, LOCKER_TOP + 1.067), (0.137, 0.031, 0.039), "5c9d95"
            )
            continue
        for j in range(8):
            h = LOCKER_TOP + 0.162 + 0.274 * j
            s.box(
                (x, face - 0.0225, h),
                (0.404, 0.045, 0.255),
                ("f6ed25", "f8ea24", "f0e31a")[(i + j) % 3],
            )
            s.box((x + 0.121, face + 0.008, h + 0.061), (0.088, 0.016, 0.032), "fff2b8")
    s.barriers.append(((-1012.7, 279.28, 2.17), (10.72, 0.24, 2.49), 0))
    sorting.build(s, face)
    yto.build(s)


def build(loop, world, planter):
    s = loop["hscourts"]
    court(s)
    shell(s)
    platform(s)
    arcade(s)
    delivery.build(s)
    details(loop, planter)
    # The canteen's indoor fan route begins at its upper door. Give
    # the separate lower exit its own approach so it can leave directly
    # past the parked car without changing the existing stair itinerary.
    key = "huashan.watergate"
    route = "walk." + key
    if key in world["index"] or route in world["index"]:
        raise ValueError("重复的西园湖侧出口")
    for ident, table in [(key, "entities"), (route, "paths")]:
        world["index"][ident] = {
            "pack": "campus.hsroads",
            "file": "tools/gamekit/huashan_parcel.py",
            "pointer": f"/{table}/{len(world[table])}",
        }
    foot = [-1122.65, -2.873, -411.8]
    world["entities"].append(
        {
            "id": key,
            "name": "西园 · 大台阶下沿湖出口",
            "p": foot,
            "tags": ["campus", "entry", "district.huashan"],
            "anchor": {
                "target": [-1123.15, -1.34, -405.95],
                "travel": True,
                "aliases": ["沿湖出口"],
            },
        }
    )
    world["paths"].append(
        {
            "id": route,
            "destination": key,
            "walkOnly": True,
            "site": "hswater",
            "points": [[-1122.65, -2.86, -406.05], [-1122.65, -2.86, -409.2], foot],
        }
    )
    for key, name, x, y, u, v, aliases in [
        (
            "parcel",
            "华山 9 栋 · 快递站",
            -990.63,
            286.11,
            -994.43,
            284.06,
            ["9栋快递站", "校圆通快递柜", "自助取件"],
        ),
        (
            "bay",
            "华山 9 栋 · 快递柜前车道",
            -999.95,
            287.52,
            -1008.7,
            285.38,
            ["快递站停车位"],
        ),
        (
            "dock",
            "华山 9 栋 · 卸货台",
            -997.29,
            283.47,
            -994.92,
            284.61,
            ["货厢地板", "卸货台"],
        ),
        (
            "driver",
            "华山 9 栋 · 轻卡驾驶位",
            *truck_ride.parked(-1.655, 4.962),
            *truck_ride.parked(0, 4.962),
            ["驾驶轻卡", "蓝色厢式货车"],
        ),
        (
            "truck",
            "华山 9 栋 · 蓝色厢车",
            -1002.31,
            291.76,
            *truck_ride.parked(0, 3.06),
            ["4米2货车"],
        ),
        ("locker", "华山 9 栋 · 取件廊", -1004.5, 283.465, -999.4, 282.61, ["快递柜"]),
        (
            "sorting",
            "华山 9 栋 · 快递站内",
            -994.22,
            281.49,
            -994.4,
            275.52,
            ["快递站内", "9栋取件区"],
        ),
        (
            "shelves",
            "华山 9 栋 · 自助取件区",
            -989.33,
            277.36,
            -987.35,
            276.03,
            ["自助货架"],
        ),
        (
            "outward",
            "华山 9 栋 · 快递站出门",
            -994.045,
            279.82,
            -994.07,
            286.43,
            ["出站"],
        ),
        (
            "yto",
            "华山 9 栋 · 校圆通柜前",
            -992.15,
            283.379,
            -987.78,
            282.869,
            ["校圆通"],
        ),
        (
            "jd",
            "华山 9 栋 · 京东寄件点",
            -991.62,
            283.49,
            -991.88,
            276.4,
            ["京东取件"],
        ),
        (
            "checkout",
            "华山 9 栋 · 自助出库机",
            -987.995,
            277.762,
            -989.44,
            279.56,
            ["出库机", "玻璃门内货架"],
        ),
        (
            "oversize",
            "华山 9 栋 · 台阶旁大件架",
            -994.59,
            281.23,
            -998.7,
            281.09,
            ["大件货架"],
        ),
        (
            "glass",
            "华山 9 栋 · 京东玻璃门",
            -991.82,
            277.73,
            -990.22,
            276.0,
            ["京东隔断"],
        ),
        (
            "grade",
            "华山 9 栋 · 门前上坡",
            -990.46,
            290.34,
            -980.5,
            291.39,
            ["快递站上坡"],
        ),
        ("bank", "华山 11 栋 · 草坡与砖路", -988.61, 288.24, -987.95, 298.6, ["草坡"]),
        (
            "apron",
            "华山 9 栋 · 站前铺地",
            -981.35,
            289.86,
            -985.3,
            285.8,
            ["快递站前坪"],
        ),
        ("bend", "华山 11 栋 · 坡顶路口", -974.61, 303.45, -987, 304.97, ["11栋坡顶"]),
        (
            "return",
            "华山 11 栋 · 坡边台阶",
            -988.25,
            294.70,
            X,
            302.1,
            ["快递站回宿舍", "11栋楼梯"],
        ),
        (
            "arcade9",
            "华山 9 栋 · 架空取件廊",
            -977.7,
            283.72,
            -971.82,
            281.34,
            ["架空取件廊"],
        ),
        (
            "parking9",
            "华山 9 栋 · 停车区楼梯",
            -969.19,
            284.61,
            -962.22,
            284.38,
            ["9栋停车区"],
        ),
        (
            "lakegate",
            "华山 9、10 栋 · 湖边路口",
            -1043.1,
            293.3,
            -1023,
            289.6,
            ["快递站西口"],
        ),
        (
            "lowercourt",
            "华山 10、11 栋 · 下院",
            -1043.3,
            320.3,
            -1028.2,
            320.6,
            ["华山下院"],
        ),
        (
            "sheds",
            "华山 11、12 栋 · 车棚平台",
            -1073.65,
            362.86,
            -1058,
            362.55,
            ["华山车棚"],
        ),
        (
            "shedwalk",
            "华山 11、12 栋 · 下院步道",
            -1025.6,
            lakeside.CENTRE,
            -1048,
            lakeside.CENTRE,
            ["车棚步道"],
        ),
        (
            "shedlake",
            "华山 11、12 栋 · 湖边入口",
            -1070.6,
            lakeside.CENTRE,
            -1044,
            lakeside.CENTRE,
            ["车棚湖边入口"],
        ),
        (
            "shedstairs",
            "华山 11、12 栋 · 下院大楼梯",
            -1031.6,
            lakeside.CENTRE,
            -1018,
            lakeside.CENTRE,
            ["车棚大楼梯"],
        ),
        (
            "upperwalk",
            "华山 11、12 栋 · 上路人行道",
            -999.45,
            343.2,
            -1003.72,
            356.9,
            ["上路盲道"],
        ),
        (
            "shedtop",
            "华山 11、12 栋 · 上层路边平台",
            -1004.0,
            lakeside.CENTRE,
            -1022.8,
            lakeside.CENTRE,
            ["楼梯上平台"],
        ),
        (
            "lowsteps",
            "华山 12、13 栋 · 湖边阶前",
            -1104.7,
            384.58,
            -1088.2,
            384.55,
            ["华山湖边下院"],
        ),
        (
            "westgarden",
            "西园台阶 · 沿湖路口",
            -1116,
            405.56,
            -1102.1,
            401.7,
            ["西园台阶路口"],
        ),
        ("shore", "西园至华山宿舍 · 湖边路", -1109, 380.6, -1085, 355, ["西园湖边"]),
    ]:
        # The locker deck is above the terrain. Spawn just above the tile.
        foot_height = {
            "upperwalk": s.ground(x, y) + 0.26,
            "locker": LOCKER_TOP + 0.06,
            "dock": EXIT_TOP + 0.06,
            "sorting": 1.405,
            "shelves": 1.405,
            "outward": 1.405,
            "yto": 1.405,
            "jd": 1.405,
            "glass": 1.405,
            "oversize": EXIT_TOP + 0.06,
            "checkout": EXIT_TOP + 0.06,
            "arcade9": EXIT_TOP + 0.06,
            "parking9": EXIT_TOP + 0.06,
        }.get(key, round(s.ground(x, y) + 0.12, 3))
        if key == "shedtop":
            foot_height = lakeside.landing_height(s, x, y) + 0.06
        target_height = {
            "shedtop": lakeside.HEAD - 3.1,
            "jd": 2.64,
            "glass": 2.30,
            "arcade9": 2.28,
            "parking9": 3.08,
            "oversize": 2.18,
            "checkout": 2.44,
            "shelves": 2.51,
            "sorting": 2.52,
            "dock": 1.61,
            "bend": 4.24,
            "apron": 1.19,
            "return": BASE + 1.66,
            "bank": BASE + 1.36,
        }.get(key, round(s.ground(u, v) + 1.66, 3))
        key = "huashan." + key
        if key in world["index"]:
            raise ValueError(key)
        world["index"][key] = {
            "pack": "campus.hsroads",
            "file": "tools/gamekit/huashan_parcel.py",
            "pointer": f"/entities/{len(world['entities'])}",
        }
        world["entities"].append(
            {
                "id": key,
                "name": name,
                "p": [x, foot_height, -y],
                "tags": ["campus", "district.huashan"],
                "anchor": {
                    "travel": True,
                    "target": [u, target_height, -v],
                    "aliases": aliases,
                },
            }
        )


def details(loop, planter):
    s = loop["hscourts"]
    # Clips 4 (17–39 s and 68 s) and 5 (1 s). The front baskets
    # mostly face the lockers. Keep the walk-in gap, dock and truck clear.
    for key, x, y, angle, color in [
        ("west-01", -1018.26, 285.34, -111, "42a5ce"),
        ("west-02", -1017.39, 285.18, -99, "315374"),
        ("west-03", -1016.59, 285.36, -102, "eac542"),
        ("west-04", -1015.48, 285.29, -74, "ede3cd"),
        ("west-05", -1014.58, 285.48, -71, "e8b323"),
        ("west-06", -1011.55, 285.54, -112, "333b48"),
        ("west-07", -1010.71, 285.35, -111, "4e9bcb"),
        ("west-08", -1009.73, 285.21, -97, "e8b323"),
        ("west-09", -1008.86, 285.30, -88, "315374"),
        ("west-10", -1007.92, 285.24, -71, "719ca7"),
        ("west-11", -1006.81, 285.41, -77, "42a5ce"),
        ("west-12", -1005.77, 285.18, -92, "e8b323"),
        ("west-13", -1004.85, 285.30, -101, "42a5ce"),
        ("west-14", -1003.73, 285.53, -110, "eac542"),
        ("west-15", -1002.89, 285.44, -109, "315374"),
        ("west-16", -1001.98, 285.28, -91, "e8b323"),
        ("west-17", -1001.15, 285.33, -89, "4e9bcb"),
        ("west-18", -1000.27, 285.23, -84, "42a5ce"),
        ("west-19", -999.31, 285.29, -68, "333b48"),
        ("west-20", -998.39, 285.38, -72, "42a5ce"),
        ("east-01", -988.51, 285.40, 71, "315374"),
        ("east-02", -987.54, 285.31, 82, "333b48"),
        ("east-03", -983.14, 285.31, 107, "eac542"),
        ("east-04", -982.23, 285.23, 99, "ede3cd"),
    ]:
        yaw = math.radians(angle)
        h = s.ground(x, y) + bank.PAVING
        # Keep the filmed bays and directions. Blue/yellow shared fleets,
        # pedal and electric commuters all use the same source coordinates.
        asset = {
            "42a5ce": "blue",
            "4e9bcb": "blue",
            "e8b323": "yellow",
            "eac542": "yellow",
            "315374": "cycle",
            "719ca7": "cycle",
            "ede3cd": "cycle",
            "333b48": "moped",
        }[color]
        if ten.Parked(s, x, y, yaw - math.pi / 2).park(key, asset, color):
            continue
        scooter(s, x, y, h, yaw, color, follow=True)
        s.barriers.append(((x, y, h + 0.497), (1.44, 0.487, 0.994), yaw))
    kiosk(s, planter)
    shelters.build(s)
    for x, y, angle, paint in [
        (-1007.06, 345.67, 8, "212c35"),
        (-1007.01, 346.48, -4, "778887"),
        (-1007.05, 347.34, 2, "583333"),
        (-1006.86, 343.28, 84, "344455"),
        (-1004.09, 343.41, 96, "a5bfb8"),
        (-1003.26, 343.58, 82, "ddd5c5"),
        (-1002.38, 343.66, 94, "333539"),
        (-1006.87, 350.89, -98, "764442"),
        (-1005.95, 350.92, -82, "353b47"),
        (-1005.05, 350.87, -91, "d0cfc6"),
        (-1004.21, 350.90, -84, "335957"),
        (-1001.5, 343.6, 90, "742e30"),
        (-1031.34, 341.7, 84, "74726a"),
        (-1030.45, 341.69, 90, "3a4348"),
        (-1029.56, 341.82, 97, "d4cfc2"),
    ]:
        h = lakeside.landing_height(s, x, y) if x > lakeside.END else lakeside.BASE
        yaw = math.radians(angle)
        v = ten.Parked(s, x, y, yaw - math.pi / 2, floor=h)
        ten.bike(
            v, paint, private=True, detail=True, covered=(x in (-1003.26, -1006.87))
        )
    # Clip 5, 01:04–01:06. Keep front wheels off the tactile strip and
    # leave a space around the plane tree. Orient to the curving kerb.
    from huashan_streets import PARK_START, PARK_WIDTH, WALK, sections

    stations, knots = sections()
    # These bikes stand on the four paved courses of upper_road. Follow
    # their actual diagonals, especially at the change of grade by No. 12.
    courses = [
        [r.xy(r.half + WALK + PARK_WIDTH * k / 4) for k in range(5)]
        for r in stations if PARK_START <= r.distance <= knots[2]
    ]

    def paving_height(x, y):
        for left, right in pairwise(courses):
            for (a, d), (b, c) in zip(pairwise(left), pairwise(right)):
                for p, q in ((b, c), (c, d)):
                    dx, dy = x - a[0], y - a[1]
                    u, v = p[0] - a[0], p[1] - a[1]
                    w, z = q[0] - a[0], q[1] - a[1]
                    det = u * z - v * w
                    f, g = (dx * z - dy * w) / det, (dy * u - dx * v) / det
                    if min(f, g, 1 - f - g) >= -1e-7:
                        h = s.ground(*a)
                        return h + f * (s.ground(*p) - h) + g * (s.ground(*q) - h) + 0.206
        raise ValueError("华山上路停车带车轮超出铺地")

    for i, d in enumerate((26.8, 27.7, 28.6, 29.5, 30.5, 31.5, 32.5, 34.4, 35.35)):
        r = min(stations, key=lambda row: abs(row.distance - d))
        x, y = r.xy(r.half + 3.22 + (i % 3) * 0.07)
        yaw = math.atan2(-r.ny, -r.nx) + math.radians((7, -4, -12, 3)[i % 4])
        v = ten.Parked(s, x, y, yaw - math.pi / 2, floor=0)
        # Follow the crossfall under both tyres so the stand also clears
        # the slope. The contact band is 70% of the 94 mm tyre section.
        half = 0.094 * 0.35
        wheels = [
            [paving_height(*v.at(u, axle, 0)[:2]) for u in (-half, half)]
            for axle in (-0.49, 0.51)
        ]
        v.roll = sum(b - a for a, b in wheels) / (4 * half)
        rear, front = (max(a + v.roll * half, b - v.roll * half) for a, b in wheels)
        v.pitch = front - rear
        v.z = rear + 0.49 * v.pitch
        v.normal_height = 1 / math.hypot(1, v.pitch, v.roll)
        ten.bike(
            v,
            ("445659", "c4bdb1", "343d48", "803d39", "526277")[i % 5],
            private=True,
            detail=True,
            covered=i == 4,
        )
    planter(s, -1008.0, 374.1, s.ground(-1008.0, 374.1) + 0.206, 1.72)
    # Clip 3, 4 s. Cars sit in the recess facing the north wing.
    for x, paint in [(-1039.65, "303442"), (-1037.03, "29292d"), (-1034.38, "7f3034")]:
        car(s, x, 325.48, math.pi / 2, paint)
    yard = loop["hsyard"]
    row(yard, -1114.14, 409.93, 7, 0.064, 0.81, 0.083)
    car(yard, -1119, 409.99, 0.02, "e8e7e1")


def scooter(s, x, y, h, angle, paint, follow=False):
    # Parking angles are measured from east. Parked uses +v as its forward axis.
    v = ten.Parked(s, x, y, angle - math.pi / 2, floor=None if follow else h)
    near = bank.APPROACH < x < -977 and 282 < y < bank.TOE_Y
    ten.bike(v, paint, detail=near)


def row(s, x, y, n, yaw=0, spacing=0.87, lift=0.1):
    colors = (
        "42a5ce",
        "e8b323",
        "315374",
        "719ca7",
        "333b48",
        "eac542",
        "4e9bcb",
        "ede3cd",
    )
    rng = Random(round(x * 100 + y * 13))
    for j in range(n):
        u = x + j * spacing * math.cos(yaw)
        v = y + j * spacing * math.sin(yaw)
        h = s.ground(u, v) + lift
        scooter(
            s,
            u,
            v,
            h,
            yaw + math.pi * 0.49 + rng.uniform(-0.14, 0.14),
            rng.choice(colors),
            follow=-990 < u < -978 and 284 < v < 286,
        )
        if j % 3 == 0:
            w = min(3, n - j)
            d = (w - 1) * spacing / 2
            s.barriers.append(
                (
                    (u + d * math.cos(yaw), v + d * math.sin(yaw), h + 0.402),
                    ((w - 0.31) * spacing, 1.36, 0.835),
                    yaw,
                )
            )


def car(s, x, y, theta, paint):
    """Low-poly parked hatchback with a stepped sill and inset windows."""
    c, t = math.cos(theta), math.sin(theta)
    h = s.ground(x, y) + 0.092

    def p(u, v, z):
        return x + u * c - v * t, y + u * t + v * c, h + z

    def ring(a, b, w, z):
        return [
            p(u, v, z)
            for u, v in (
                (a, -w + 0.19),
                (a + 0.22, -w),
                (b - 0.2, -w),
                (b, -w + 0.2),
                (b, w - 0.2),
                (b - 0.2, w),
                (a + 0.22, w),
                (a, w - 0.19),
            )
        ]

    prev = None
    for a, b, w, z, col in [
        (-2.06, 2, 0.811, 0.188, DARK),
        (-2.14, 2.09, 0.91, 0.41, DARK),
        (-2.12, 2.08, 0.91, 0.762, paint),
        (-2.05, 1.97, 0.86, 0.887, paint),
        (-1.91, 1.37, 0.857, 0.942, paint),
        (-1.55, 0.676, 0.714, 1.48, "384e5d"),
        (-1.45, 0.59, 0.674, 1.54, paint),
    ]:
        q = ring(a, b, w, z)
        if prev:
            s.mesh(
                prev + q,
                [(i, (i + 1) % 8, 8 + (i + 1) % 8, 8 + i) for i in range(8)],
                col,
            )
        prev = q
    s.mesh(q, [tuple(range(8))], paint)
    for d in (-1, 1):
        for u in (-1.32, -0.35, 0.576):
            s.beam(
                p(u, d * 0.864, 0.93), p(u - 0.042, d * 0.72, 1.49), 0.08, 0.067, DARK
            )
        s.box(p(-2.121, d * 0.468, 0.695), (0.044, 0.398, 0.135), RED, theta)
        s.box(p(2.065, d * 0.452, 0.652), (0.045, 0.388, 0.14), WHITE, theta)
        s.box(p(0.921, d * 0.95, 1.015), (0.27, 0.182, 0.129), paint, theta)
        for u in (-1.34, 1.31):
            for r, w, col in (
                (0.337, 0.96, "282830"),
                (0.215, 0.97, "a7a5a2"),
                (0.092, 0.98, STEEL),
            ):
                v = [
                    p(
                        u + math.sin(j * math.pi / 6) * r,
                        d * w,
                        0.32 + math.cos(j * math.pi / 6) * r,
                    )
                    for j in range(12)
                ]
                s.mesh(v, [list(range(12))[::d]], col)
    s.barriers.append((p(0, 0, 0.78), (4.15, 1.8, 1.53), theta))


def kiosk(s, planter):
    # Green corrugated recycling kiosk along the 10/11 forecourt.
    patch(s, -1000.54, -994, 327.5, 338, "d3c3b4", 0.093)
    # Keep the northern end clear of the curved tactile paving.
    cy = 332.58
    solid(s, (-999.12, cy, 6.78), (2.35, 8.4, 2.66), "26623f")
    s.box((-998.97, cy, 8.15), (2.88, 8.74, 0.167), "437b57")
    for i in range(46):
        s.box((-997.926, cy - 4.01 + i * 0.18, 6.83), (0.044, 0.048, 2.53), "377750")
    for j in range(5):
        y = cy - 3.21 + j * 1.6
        s.box((-997.852, y, 6.54), (0.12, 1.254, 1.665), "539867")
        s.box((-997.781, y, 6.933), (0.041, 1.05, 0.62), "233d35")
        s.box((-997.73, y, 6.608), (0.28, 1.105, 0.056), "d8d8ca")
        s.box(
            (-997.782, y, 6.18),
            (0.04, 0.74, 0.416),
            ["3a73a3", "aaa89c", "60af72", "387aa2", "b3624b"][j],
        )
        s.box((-997.781, y, 7.47), (0.067, 1.05, 0.253), WHITE)
    s.box((-997.641, cy, 7.928), (0.204, 8.13, 0.068), "edffdf")
    row(s, -996.54, 329.02, 6, math.pi / 2, spacing=0.72)
    planter(s, -995.41, 327.74, 5.57, math.pi / 2)


def strip_old_paths(site, fit):
    """Second pavement bake in the terrain atlas, independent of road_mesh."""
    from huashan_court import runs
    from huashan_pages import _axis, _page
    from huashan_streets import SHORE, projection

    # The older terrace bake placed palm trunks over the lower lane. Retire
    # those freestanding fronds together with their suspended stems.
    palms = {"52443700", "2e502800", "3f6b3200", "56603800", "5f6e3c00"}
    blocks = {(r["page"], r["chunk"]): r for r in fit["display"]}
    for page in site.world["atlas"]["pages"]:
        if (
            page[4] > -944
            or page[7] < -1135
            or page[6] > -272
            or page[9] < -410
            or page[5] > 9
        ):
            continue
        chunks, data = _page(site, page)
        first = offset = 0
        for j, (n, x, h, z, step, tex) in enumerate(chunks):
            start = offset
            ink = offset + 18 * n
            offset = ink + (4 if tex < 2 else 9) * n
            fragment = first
            first += n
            if tex >= 2:
                continue
            hide = set()
            for i in range(n):
                ink_id = data[ink + i : ink + 4 * n : n].hex()
                if ink_id in palms:
                    u = sum(_axis(data, start, n, i, x, step, 0)) / 3
                    v = -sum(_axis(data, start, n, i, z, step, 2)) / 3
                    if -1096 < u < -1089 and 366 < v < 383:
                        hide.add(i)
                    continue
                if ink_id not in (
                    "aeaa9900",
                    "aa947a00",
                    "99b76104",
                    "797b7705",
                    "b5ad9900",
                ):
                    continue
                xs = _axis(data, start, n, i, x, step, 0)
                ys = [-v for v in _axis(data, start, n, i, z, step, 2)]
                u, v = sum(xs) / 3, sum(ys) / 3
                # Short diagonals of the old gallery walk lay across the
                # new bank. The court now meets the wall at its own grade.
                if (
                    ink_id in ("aeaa9900", "99b76104")
                    and -1075 < u < lakeside.END
                    and 365 <= v < 367
                    and max(ys) < 367.2
                ):
                    hide.add(i)
                    continue
                if (
                    ink_id == "aeaa9900"
                    and min(xs) < -1007
                    and max(xs) > -1021
                    and min(ys) < 342
                    and max(ys) > 340
                ):
                    hide.add(i)
                    continue
                if lakeside.inside(u, v):
                    hide.add(i)
                    continue
                # The upper landing replaces the high tip of the original
                # sidewalk. Its centre can be outside the replacement area.
                if (ink_id == "aeaa9900" and min(ys) >= 339.99 and max(ys) <= 342
                        and any(-1005.2 < x < -1001.9 and y > 341.8
                                for x, y in zip(xs, ys))):
                    hide.add(i)
                    continue
                # Long triangles from the old landing cross the new recess
                # even though their centroids are behind the original wall.
                if (
                    ink_id == "aeaa9900"
                    and min(xs) < -963
                    and max(xs) > -978.2
                    and max(ys) > 279
                    and min(ys) < 284.6
                    or ink_id == "99b76104"
                    and min(ys) < 287.9
                    and max(ys) > 286
                    and -970 < min(xs) < -964
                ):
                    hide.add(i)
                    continue
                if ink_id == "aeaa9900" and -990 < u < -986 and 311.65 <= v < 314.12:
                    hide.add(i)
                    continue
                # Retire the isolated old plaza and grass fragments over the
                # shared replacement mesh. Keep the adjoining main street.
                if (
                    ink_id in ("b5ad9900", "797b7705", "99b76104")
                    and min(xs) >= -987
                    and max(xs) <= -970
                    and min(ys) > 297
                    and max(ys) < 314
                    and (max(xs) <= -973 or max(ys) < 308)
                ):
                    hide.add(i)
                    continue
                # Suppress the redundant baked path through the lawn and
                # the old short stair apron now occupied by the counter.
                if (
                    -1022 < u < -978
                    and 272 < v < 300.38
                    or -988 < u < -970
                    and 286 < v < 300.6
                    or -977 < u < -945.7
                    and 282.84 < v < 287.94
                ):
                    hide.add(i)
                    continue
                if ink_id in ("797b7705", "b5ad9900"):
                    if (
                        -1133.7 < u < -1113
                        and 395 < v < 408.5
                        or -1134 < u < -1040
                        and 284 < v < 399
                        and any(
                            projection((u, v), a, b)[0] < 4.34
                            for a, b in pairwise(SHORE)
                        )
                    ):
                        hide.add(i)
                    continue
                # The previous landing extends several metres under No. 9.
                # An outlying triangle can cross the lowered walk with its
                # centroid still on the uncut side of the retaining wall.
                if (
                    ink_id in ("99b76104", "aeaa9900")
                    and -1001.2 < u < -989.3
                    and 280.6 < v < 288.8
                    and min(xs) < -992.05
                    and max(ys) > 280.92
                ):
                    hide.add(i)
                    continue
                if -1032.58 < u < -1000 and 273 < v < 282.94:
                    hide.add(i)
                    continue
                if ink_id == "aeaa9900":
                    if (
                        -1033.8 < u < -992
                        and max(ys) > 282.86
                        and v < 289
                        or -1016 < u < -986
                        and 297 < v < 311.7
                    ):
                        hide.add(i)
                elif ink_id == "aa947a00":
                    # The baked centre strip rises almost 1.4 m above
                    # the new lane and is visible end-on from the bays.
                    if -1038 < u < -985 and 290 < v < 294:
                        hide.add(i)
                elif (
                    -1032 < u < -992
                    and 282.5 < v < 289.9
                    or -1034 < u < -1022
                    and 289 < v < 295.9
                    or -1022 < u < -986
                    and 290 < v < 300.5
                    or -988.7 < u < -985.5
                    and 300 < v < 310
                ):
                    hide.add(i)
            if not hide:
                continue
            r = blocks.get((page[11], j))
            if r is None:
                r = {"page": page[11], "chunk": j, "fragment": fragment, "faces": n}
                fit["display"].append(r)
            for i, count in r.get("omit", []):
                hide.update(range(i, i + count))
            r["omit"] = runs(hide)
