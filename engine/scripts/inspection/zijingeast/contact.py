# SPDX-License-Identifier: MIT
"""Build contacts from the fitted tops. Keep the original 3 through streets open."""
from collections import defaultdict

import numpy as np

from fit import C, Tops, normal
from supports import pages


def shell(out, low, high, lid=False):
    x, y, z = low
    u, v, w = high
    a, b, c, d = [x, y, z], [u, y, z], [u, y, w], [x, y, w]
    e, f, g, h = [x, v, z], [u, v, z], [u, v, w], [x, v, w]
    out.extend([[a, e, f], [a, f, b], [b, f, g], [b, g, c],
                [c, g, h], [c, h, d], [d, h, e], [d, e, a]])
    if lid:
        out.extend([[e, h, g], [e, g, f], [a, b, c], [a, c, d]])


def fence(out, x0, x1, post):
    # A continuous plane running inside the rails. Do not feed Rapier the
    # 84k individual arch triangles, or invisible caps above the metal.
    n = int(np.ceil((x1-x0)/1.5))
    for x in np.linspace(x0, x1, n+1):
        bottom, top, z = post(x)
        a, b = (x, bottom, z), (x, top, z)
        if x > x0:
            out.extend([[prev, a, b], [prev, b, upper]])
        prev, upper = a, b


def hardware(out, bed, bodies):
    def pieces(mesh):
        points = bodies[mesh][0].reshape(-1, 3)
        x, y, z = points.T
        for side in (-1, 1):
            feet = points[((z-481)*side > 0) & (y < bed.ground(x, z)+.48)]
            rows = feet[np.argsort(feet[:, 0])]
            for group in np.split(rows, np.where(np.diff(rows[:, 0]) > (1.5 if "Planter" in mesh else .8))[0]+1):
                if len(group):
                    yield group.min(0), group.max(0)
    boxes = list(pieces('TS_ZE_SF_Planter_Wood'))
    if len(boxes) != 16:
        raise ValueError('Resurvey planter contacts')
    for a, b in boxes:
        top = (a[1]+b[1])*.5+.42
        shell(out['wood'], [a[0], a[1]-.09, a[2]], [b[0], top, b[2]], True)
    for name, half, h, count in [('Lamp_Poles', .092, 8.4, 16), ('Sign_Poles', .046, 2.65, 10),
                                 ('Prop_CctvPole', .065, 4.58, 2), ('Prop_Hydrant', .102, .89, 1),
                                 ('Prop_Postbox', .19, 1.34, 1), ('Prop_Base', .18, 1.01, 1)]:
        posts = list(pieces('TS_ZE_SF_'+name))
        if len(posts) != count:
            raise ValueError('Changed post count: '+name)
        for a, b in posts:
            x, _, z = (a+b)/2
            y = bed.pavement(x, z)
            shell(out['steel'], [x-half, y-.05, z-half], [x+half, y+h, z+half])
    # Keep the cantilever over the road. Only the real upright reaches the ground.
    x, z = C.GANTRY_X, -C.GANTRY_COLUMN_Y
    y = bed.pavement(x, z)
    shell(out['steel'], (x-.19, y-.1, z-.19), (x+.19, y+5.45, z+.19))
    for key in ('TS_ZE_SF_Gantry_Bezel', 'TS_ZE_SF_Gantry_Steel'):
        t = bodies[key][0]
        p = t[t[:, :, 1].min(1) > y+4].reshape(-1, 3)
        shell(out['steel'], p.min(0), p.max(0), True)
    for side, spans in [(1, C.ARCH_FENCE_SOUTH_SEGMENTS), (-1, C.ARCH_FENCE_NORTH_SEGMENTS)]:
        def post(x):
            z = -C.kerb_south_y(x)-2.45 if side > 0 else -C.kerb_north_y(x)+2.45
            y = bed.ground(x, z)
            return y-.04, y+.9, z
        for a, b in spans:
            fence(out['steel'], a, b, post)
    fence(out['steel'], 559., 613.5, lambda x: (bed.pavement(x, 472.)+.39, bed.pavement(x, 472.)+1.72, 472.35))
    fence(out['steel'], 745.2, 783.4, lambda x: (bed.pavement(x, 471.)+.1, bed.pavement(x, 471.)+1.2,
                                                 -C.kerb_north_y(x)-2.58))
    for a, b in ((613.5, C.NORTH_SIDE_ROAD_X[0]), (C.NORTH_SIDE_ROAD_X[1], 686.)):
        def railing(x):
            y = C.north_terrace_top_z(x)-6.13+bed.adjust(x, 472.)
            return y+.55, y+1.82, 472.35
        fence(out['steel'], a, b, railing)
    # The handrails follow the treads, leaving the centre strip clear.
    for z in [489.61, 491.34]:
        def rail(x):
            y = 5.34-2.34*np.clip((x-593)/4.5, 0, 1)
            return y-.12, y+.94, z
        fence(out['steel'], 592., 598.25, rail)


def stairs(out, t):
    # The Blender treads have projecting lips and duplicate, overlapping
    # top faces. Walking each lip as a tiny wall snags the capsule. Keep
    # both landings and join the centres of the fifteen actual treads.
    flat = t[normal(t)[:, 1] > .96]
    at = Tops(flat)
    z0, z1 = flat[:, :, 2].min(), flat[:, :, 2].max()
    x = np.r_[591.5, 593.15+np.arange(15)*.30, 597.65, 598.5, 599.5]
    y = at.sample(x, 490.6, -99.)
    if min(y) < 2.9 or np.max(abs(np.diff(y[1:16])+.15)) > .005:
        raise ValueError('Recheck the south stair nosings')
    for i in range(1, len(x)):
        a, b = [x[i-1], y[i-1], z0], [x[i-1], y[i-1], z1]
        c, d = [x[i], y[i], z1], [x[i], y[i], z0]
        out.extend([[a, b, c], [a, c, d]])


def build(bed, batches):
    out = defaultdict(list)
    for key, (t, _) in batches.items():
        n = normal(t)[:, 1]
        if key == 'ZE_South_Stairs_Concrete':
            stairs(out['walk'], t)
        elif key.startswith(('ZE_Sidewalk_', 'ZE_Kerb_', 'ZE_TreePit_')):
            if 'Tactile' not in key:
                out['walk'].extend(t[n > .65])
            if key.startswith('ZE_Kerb_'):
                out['wall'].extend(t[abs(n) < .5])
        elif key.endswith(('_Grass', '_Soil')) and key.startswith('ZE_'):
            # The authored backfill has return skirts. They are vertical,
            # not a second walkable surface inside the retaining wall.
            out['bank'].extend(t[n > .1])
        elif key.endswith(('_Wall', '_Walls', '_Plinth', '_Coping', 'Bridge_North_Kerb')):
            out['wall'].extend(t[n < .65])
            out['cap'].extend(t[n >= .65])
    hardware(out, bed, batches)
    # Sample exactly the same centimetre-quantized triangles as the runtime.
    tops = {k: Tops(np.round(out[k], 2)) for k in ('walk', 'bank', 'cap')}
    records, raw = [], bytearray()
    for key in sorted(out):
        for row, data in pages(out[key], 'eastapproach-'+key):
            records.append(row)
            raw.extend(data)
    material = {'walk':'stone', 'wall':'stone', 'bank':'grass', 'cap':'stone', 'steel':'metal', 'wood':'wood'}
    header = dict(pages=records, supports=['eastapproach-'+k for k in tops],
                  materials={'eastapproach-'+k: v for k, v in material.items()})
    print('Contacts:', {k:len(v) for k, v in out.items()})
    return tops, header, bytes(raw)
