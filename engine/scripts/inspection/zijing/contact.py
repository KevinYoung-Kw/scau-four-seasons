# SPDX-License-Identifier: MIT
"""Sample the author's surfaces in metres. Preserve the lower road and piers."""
from collections import defaultdict

from approach import axis, base, edge, lane, profile67
from mesh import DATUM, position
from trellis import WEST, INNER, BED, BAYS, PITCH
from supports import pages
from layby import apron


def at(x, d, h=0):
    a, b, c = position(x, d, h)
    return (a, c-DATUM, -b)


def walk(x):
    return .148-.143*max(0, 1-min(x-307, 559-x)/2.6)


def ramp(x, d, h=0):
    return x, base(x, d)-DATUM+h, -axis(x)-d


def quad(dst, a, b, c, d):
    dst.extend(((a, b, c), (a, c, d)))


def box(dst, point, a, b, lo, hi, ymin, ymax, caps=True):
    # Follow the cambers at both edges, including the trough on the crest.
    ring = [(a, lo), (b, lo), (b, hi), (a, hi)]
    low = [point(x, d, ymin) for x, d in ring]
    top = [point(x, d, ymax) for x, d in ring]
    for i in range(4):
        # Without caps only keep the continuous sides parallel to X.
        if caps or i % 2 == 1:
            quad(dst, low[i-1], low[i], top[i], top[i-1])
    if caps:
        quad(dst, *reversed(low))
    quad(dst, *top)


def promenade(faces):
    for sign in (-1, 1):
        for x in range(307, 559):
            lo, hi = sorted((6.17*sign, 7.78*sign))
            quad(faces['walk'], at(x, lo, walk(x)), at(x+1, lo, walk(x+1)),
                 at(x+1, hi, walk(x+1)), at(x, hi, walk(x)))
            # Raised flower trough, separate from the paved footway.
            d = sign*BED
            box(faces['bed'], at, x, x+1, d-.26, d+.26, -.02, .40, x in (307, 558))
            d = sign*7.78
            quad(faces['outer'], at(x, d, -.33), at(x+1, d, -.33),
                 at(x+1, d, walk(x+1)), at(x, d, walk(x)))
        for i in range(103):
            a = 311.06+(555.55-311.06)*i/103
            b = 311.06+(555.55-311.06)*(i+1)/103
            d = sign*7.66
            box(faces['outer'], at, a, b, d-.08, d+.08, .14, 1.23, False)
        for i in range(BAYS+1):
            x = WEST+PITCH*i
            d = sign*INNER
            box(faces['socket'], at, x-.159, x+.159, d-.159, d+.159, -.01, .36)
            for post in (d, sign*BED):
                box(faces['frame'], at, x-.05, x+.05, post-.05, post+.05, .36, 2.95)
            # Real overhead cross-beam. The open road has no ceiling.
            lo, hi = sorted((d, sign*7.68))
            box(faces['frame'], at, x-.035, x+.035, lo, hi, 2.90, 3.)
            if i < BAYS:
                box(faces['frame'], at, x, x+PITCH, d-.03, d+.03, .50, .56, False)
                for beam in (d, sign*BED, sign*7.65):
                    box(faces['frame'], at, x, x+PITCH, beam-.03, beam+.03, 2.98, 3.04, False)


def approach(faces):
    # No broad-phase hump box. The existing wheel-contact profile is the
    # only crown at X 282. This sheet is the asphalt underneath it.
    for sign in (-1, 1):
        def paved(x, k):
            return ramp(x, sign*(0., 3.5, min(6.75, edge(x)), edge(x))[k])

        def sidewalk(x, t):
            lift = .128*profile67.ease(307, 303, x)*profile67.ease(259, 261, x)
            a, y, z = ramp(x, sign*edge(x), lift)
            return a, y, z-sign*t

        for i in range(96):
            x, end = 259+i*.5, 259+(i+1)*.5
            for fn, boundaries, key in ((paved, (0, 1, 2, 3), 'approach'),
                                         (sidewalk, (0, 1.72), 'walk')):
                for lo, hi in zip(boundaries, boundaries[1:]):
                    a, b = (lo, hi) if sign > 0 else (hi, lo)
                    quad(faces[key], fn(x, a), fn(end, a), fn(end, b), fn(x, b))
        for x in ((262., 270., 278., 292.) if sign > 0 else (263., 271., 278.5, 285.)):
            d = sign*3.96
            box(faces['box'], ramp, x-.31, x+.31, d-.23, d+.23, 0, .55)


def section(x):
    # Increasing game Z, with road wear, kerb and walkable deck independent.
    samples = (7.78, 6.17, 5.65, 3.53, .35, 0., -.35, -3.53, -5.65, -6.17, -7.78)
    return [list(map(lambda v: round(v, 5), at(x, d, walk(x) if abs(d) >= 6.17 else 0)))
            for d in samples]


def lead(x):
    # Track both sides of the kerb as the approach tapers into the span.
    w = edge(x)
    lift = .128*profile67.ease(307, 303, x)*profile67.ease(259, 261, x)
    samples = (w+1.72, w+.01, w, 3.5, .35, 0., -.35, -3.5, -w, -w-.01, -w-1.72)
    points = []
    for d in samples:
        a, h, z = ramp(x, max(-w, min(w, d)), lift if abs(d)>w else 0)
        points.append([a, round(h, 5), round(-axis(x)-d, 5)])
    return points


def bands(x):
    # Narrow paths keep two neighbouring cells where a diagonal crosses a
    # lattice boundary. Their separation leaves one cell under the planters.
    width = .64 if x < 307 else .54
    walking, cycling = round(lane(x, 2), 5), round(lane(x, 1), 5)
    return [[-walking, width, 138], [-cycling, width, 141],
            [-1.46, 1.46, 13], [1.46, 1.46, 13],
            [cycling, width, 141], [walking, width, 138]]


def road_axes():
    # Re-seat the source centre lines on the motor lanes. Preserve shared
    # endpoints with their adjoining campus ways and the underpass datum.
    lines = [('188244779.0', 1, [[311.48, 487.36], [542.23, 483.98], [555, 483.79]]),
             ('853584765.0', -1, [[555.55, 478.21], [310.95, 480.49]])]
    return [dict(id=key, before=points,
                 after=[[x, round(-axis(x)+sign*lane(x, 0), 5)] for x, z in points])
            for key, sign, points in lines]


def build():
    faces = defaultdict(list)
    deck = [section(x) for x in range(307, 560)]
    for p, q in zip(deck, deck[1:]):
        for i in range(2, 8):
            quad(faces['deck'], p[i+1], q[i+1], q[i], p[i])
    promenade(faces)
    approach(faces)
    bay = apron()
    faces['apron'].extend(bay['paving'])
    faces['outer'].extend(bay['edge'])
    records, data = [], bytearray()
    for key in sorted(faces):
        for row, raw in pages(faces[key], 'zijing-'+key):
            records.append(row)
            data.extend(raw)
    materials = {'frame': 'metal', 'socket': 'stone', 'walk': 'stone', 'outer': 'stone',
                 'bed': 'stone', 'box': 'wood', 'deck': 'solid', 'approach': 'solid', 'apron': 'solid'}
    return dict(pages=records, supports=['zijing-'+k for k in ('walk', 'deck', 'approach', 'apron')],
                materials={'zijing-'+k: v for k, v in materials.items()},
                viaduct=dict(axes=road_axes(), rows=[lead(x) for x in range(259, 307)]+deck,
                              lanes=[bands(x) for x in range(259, 560)])), bytes(data)
