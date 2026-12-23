# SPDX-License-Identifier: MIT
"""One survey controls the visible stairs, risers, aprons and playable grade."""
from collections import defaultdict

import numpy as np

from station import HALL, TENT

BAY = TENT[0]-21.916
CANOPY = (TENT[0]-18.10, TENT[0]+.1)
SHOP = (HALL[0]-29.11, HALL[0]+.11)
SHOP_EDGE = HALL[2]-.755
TENT_EDGE = TENT[2]-1.2665
ROAD = 640.58
T = TENT[1]-.01
H = HALL[1]
BOTTOM = -7.18


def grade(x):
    return T if x < 1093 else H


def placement(survey, road, geometry, sha):
    if survey['road'] != road or survey['geometry'] != geometry:
        raise ValueError('Measure the current road again')
    grid = []
    for x, z, key, before in survey['measurements']:
        if z < 642 or 1092 < x < 1106:
            continue
        after = min(before, round(grade(x)*100)-22)
        if after < before:
            grid.append([key, before, after])
    targets = {i: (x, y, z) for i, x, y, z in survey['grove']}
    targets[15335] = (107737, -496, 64300)  # exact hole centred at u=14.13, v=-.50
    targets[7504] = (107134, -498, 64675)
    if set(targets) != {r[0] for r in survey['verge']}:
        raise ValueError('Resurvey the planted verge')
    roots = [r+list(targets[r[0]]) for r in survey['verge']]
    render = []
    for part in survey['soil']:
        lower = []
        for k, x, before, gutter in part['points']:
            # Keep the narrow drain clear while preserving the sloping verge.
            # Taper the outside edge at the west tree bed.
            top = grade(x)-(.11 if x < 1069 else .53)
            after = before-round(.113/part['step']) if gutter else round((top-part['y'])/part['step'])
            if after < before:
                lower.append([k, before, after])
        if lower:
            render.append(dict(page=part['page'], chunk=part['chunk'], fragment=part['fragment'],
                               faces=part['faces'], lower=lower, drop=[]))
    if not render:
        raise ValueError('No verified grass corners below the station')
    return dict(asset='tsexpress', site='ts-express', sha256=sha, fallback=False,
                survey=dict(road=road, grid=grid), trees=roots, grid=[], physical=[], render=render)


def quad(dst, a, b, c, d):
    dst.extend([(a, b, c), (a, c, d)])


def frontage(survey, faces):
    art = defaultdict(list)
    colors = {'edge': [.265, .258, .232, 1], 'plinth': [.174, .162, .149, 1],
              'limestone': [.426, .421, .39, 1], 'step': [.375, .359, .323, 1],
              'nose': [.532, .503, .451, 1]}
    coords, heights = zip(*survey['street'])

    def street(x):
        return round(float(np.interp(x, coords, heights))*.01, 3)

    def panel(label, points, kind=None):
        quad(art[label], *points)
        if kind:
            quad(faces[kind], *points)

    def side(a, b, bottom=BOTTOM, label='plinth', collision=False):
        c, d = (b[0], bottom, b[2]), (a[0], bottom, a[2])
        panel(label, (a, b, c, d), 'base' if collision else None)

    def terrace(a, b, z, end, levels, finish, profile=False):
        lo, hi, backlo, backhi = levels
        p, q = (a, lo, z), (b, hi, z)
        r, s = (a, backlo, end), (b, backhi, end)
        quad(faces['approach'], p, r, s, q)
        if profile:
            low, high = (a, lo, z+.026), (b, hi, z+.026)
            panel('nose', (p, low, high, q))
            panel(finish, (low, r, s, high))
        else:
            panel(finish, (p, r, s, q))
        return p, q, r, s

    def stairs(a, b, top, count, edge):
        # Level nosings follow the street crossfall toward a flat jamb.
        # The first riser sits on the existing grade at the edge of the road.
        for i in range(count):
            k = (i+1)/count
            left = street(a)*(1-k)+top*k
            right = street(b)*(1-k)+top*k
            z0 = ROAD+(edge-ROAD)*i/count
            z1 = ROAD+(edge-ROAD)*k
            p, q, r, s = terrace(a, b, z0, z1, (left, right, left, right), 'step', True)
            if i:
                panel('edge', (p, q, prevright, prevleft), 'base')
            else:
                side(p, q, collision=True)
            if a in (CANOPY[0], SHOP[0]):
                side(r, p, collision=True)
            prevleft, prevright = r, s

    def split(a, b):
        points = [a]+[x for x in coords if a < x < b]+[b]
        return zip(points, points[1:])

    # The low end of each flight remains rollable. No steps cross the road.
    for (left, right), stop, top, count, edge in (
            (CANOPY, 1086., T, 7, TENT_EDGE), (SHOP, 1124., H, 8, SHOP_EDGE)):
        for a, b in split(left, stop):
            stairs(a, b, top, count, edge)
        for a, b in split(stop, right):
            p, q, r, s = terrace(a, b, ROAD, edge, (street(a)+.025, street(b)+.025, top, top), 'limestone')
            side(p, q)
            if b == right:
                side(q, s, collision=True)
            if a == stop:
                # Sloped stringer between the stair flight and the ramp.
                end = street(a)
                for j in range(count):
                    z0 = ROAD+(edge-ROAD)*j/count
                    z1 = ROAD+(edge-ROAD)*(j+1)/count
                    h = end+(top-end)*(j+1)/count
                    side((a, h, z0), (a, h, z1), end-.03, 'edge', True)
    # Neither source slab reaches the sloping terrain at all four corners.
    # Keep the original contact surface exposed and only extend its footing.
    for a, b, z0, z1, y in ((BAY, CANOPY[0], TENT[2]-.74, TENT[2]+5.86, T-.05),
                              (*CANOPY, TENT_EDGE, TENT[2]+6.45, T-.08),
                              (*SHOP, SHOP_EDGE, HALL[2]+6.30, H-.09)):
        p, q, r, s = (a, y, z0), (b, y, z0), (a, y, z1), (b, y, z1)
        side(p, q, collision=a == BAY)
        side(s, r, collision=True)
        side(r, p, collision=True)
        side(q, s, collision=b != CANOPY[0])
    # Retaining edge on the western tree bed. A low kerb follows the open JD sign.
    for i in range(8):
        a = BAY+i*(CANOPY[0]-BAY)/8
        b = a+(CANOPY[0]-BAY)/8
        y = T+.042
        terrace(a, b, 642.60, 642.76, (y,)*4, 'edge' if i%2 else 'step')
        side((a, y, 642.60), (b, y, 642.60), label='edge', collision=True)
    # Close the reveal behind the fabric and below the Maker 18 retaining
    # wall. The original wall stops short of the lowered grass in the west.
    # The drainage bed is recessed below, never over the public footway.
    colors['drain'] = [.082, .077, .066, 1]
    for span in ((1067., 1093.18), (1104., 1139.)):
        for a, b in split(*span):
            h0, h1 = [min(street(x)-.18, grade(x)-.35) for x in (a, b)]
            terrace(a, b, 649.16, 651.55, (h0, h1, h0-.03, h1-.03), 'drain')
            rail = (a, h0, 650.45), (b, h1, 650.45)
            panel('plinth', (rail[0], rail[1], (b, -2.35, 650.45), (a, -2.35, 650.45)), 'base')
    # The cut grass triangles at the stone stair do not share all vertices.
    # Give the exposed section a soil bed under the surveyed surface, below
    # both the walk mesh and the grass. Never lay a second walkable floor.
    colors['soil'] = [.033, .057, .021, 1]
    soil = {(x, z): (x, h*.01-.57, z) for x, z, _, h in survey['measurements']}
    for x in range(1092, 1106, 2):
        for z in range(640, 650, 2):
            quad(art['soil'], soil[x, z], soil[x, z+2], soil[x+2, z+2], soil[x+2, z])
    return [('门前/'+name, v, colors[name]) for name, v in art.items()]
