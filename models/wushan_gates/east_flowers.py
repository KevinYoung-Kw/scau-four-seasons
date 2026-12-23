# SPDX-License-Identifier: GPL-3.0-only
"""East gate container garden, reconstructed from the 00:36–00:59 approach.

Locations, stand heights and species are estimates. The lattice stand, the row
of white pots, the low slatted bench and the sill beside the tiled wall are
separate structures. No external leaf cards, scene objects or texture files.
"""

from math import cos, pi, sin, tau
from random import Random

from geometry import cycle


PAD = 0.13
POTS, RACKS, PLANTS = "GardenPots", "FlowerStands", "ContainerPlants"
LEAVES = ("ef_deep", "ef_leaf", "ef_sage", "ef_lime")
BLOOM = {
    "rose": ("ef_wine", "ef_pink", "ef_rose"),
    "lilac": ("ef_mauve", "ef_blush", "ef_lilac"),
    "coral": ("ef_coral", "ef_rose", "ef_blush"),
}


def _palette(g):
    for name, colour in {
        "deep": "#294629", "leaf": "#446533", "sage": "#62843d", "lime": "#8fab4c",
        "wine": "#ab1557", "pink": "#db157a", "rose": "#ec4084",
        "mauve": "#b766a4", "blush": "#eda8bc", "lilac": "#efbfde",
        "coral": "#e86352", "bud": "#ffdf96", "wood": "#796148", "soil": "#392d28",
        "timber": "#87593e", "stain": "#694536", "concrete": "#aaa597",
        "shadow": "#716f6b", "stone": "#d0ceca", "terracotta": "#905745",
    }.items():
        g.material("ef_" + name, colour, 0.85 if name == "soil" else 0.59)
    for name, colour in {
        "white": "#edece7", "jade": "#acd2cf", "rim": "#43776e",
        "indigo": "#39527d", "charcoal": "#493d38",
    }.items():
        g.material("ef_" + name, colour, 0.25)
    g.material("ef_iron", "#332c29", 0.38, 0.63)


def _pot(g, x, y, z, r, h, kind):
    # Turn a profile from the small foot to the rolled lip, then in to the soil.
    # Material changes share the ring coordinates, including the jade band.
    coat = "ef_white" if kind == "china" else "ef_" + kind
    lip = {"jade": "ef_rim", "china": "ef_indigo"}.get(kind, coat)
    foot, shoulder = (0.61, 0.86) if kind == "china" else (0.74, 0.97)
    if kind == "jade":
        foot, shoulder = 0.67, 0.81
    profile = [
        (foot, 0, coat), (foot, 0.042, coat), (foot - 0.03, 0.057, lip),
        (foot + 0.08, 0.13, coat), (0.99 if kind == "jade" else shoulder, 0.78, coat),
        (shoulder, 0.875, coat), (shoulder, 0.906, lip), (1, 0.925, coat),
        (1, 0.976, coat), (0.969, 1, coat), (0.905, 1, lip),
        (min(0.88, shoulder - 0.045), 0.88, coat),
    ]
    n = 36 if kind in ("china", "jade") else 28
    circle = cycle(n)
    sides = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    prev = []
    for j, (a, b, mat) in enumerate(profile):
        ring = [(x + u * r * a, y + v * r * a, z + b * h) for u, v in circle]
        if j:
            g.mesh(POTS, mat, prev + ring, sides)
        else:
            g.mesh(POTS, mat, ring, [tuple(reversed(range(n)))])
        prev = ring
    g.mesh(POTS, "ef_soil", ring, [tuple(range(n))])
    if kind == "china":
        # Cobalt petal rosettes curved around the tapered vessel body.
        def dot(angle, height):
            a = foot + 0.08 + (shoulder - foot - 0.08) * (height - 0.13) / 0.65
            return x + cos(angle) * (r * a + 0.001), y + sin(angle) * (r * a + 0.001), z + height * h

        for i in range(6):
            centre = tau * i / 6
            for u, v in cycle(5):
                g.mesh(POTS, lip, [
                    dot(centre, 0.5), dot(centre + 0.15*u + 0.07*v, 0.5 + 0.09*v - 0.04*u),
                    dot(centre + 0.28*u, 0.5 + 0.16*v),
                    dot(centre + 0.15*u - 0.07*v, 0.5 + 0.09*v + 0.04*u),
                ], [(0, 1, 2), (0, 2, 3)])
    return x, y, z + 0.88 * h


def _offset(p, angle, radius, height):
    return p[0] + radius * cos(angle), p[1] + radius * sin(angle), p[2] + height


def _leaf(g, p, angle, length, rise, colour, width=0.27):
    # The shallow fold catches a thin highlight along the midrib.
    tip = _offset(p, angle, length, rise)
    verts = [p]
    for t, scale in ((0.34, 1.0), (0.73, 0.62)):
        q = _offset(p, angle, length*t, rise*t + 0.11*length*sin(t*pi))
        for i in (-1, 0, 1):
            dz = scale * width * length * (0.14*i - 0.29*abs(i))
            verts.append(_offset(q, angle + pi/2, width*length*i*scale, dz))
    verts.append(tip)
    g.mesh(PLANTS, colour, verts, [(0, 1, 2), (0, 2, 3), (1, 4, 5, 2), (2, 5, 6, 3),
                                   (4, 7, 5), (5, 7, 6)])


def _spray(g, p, angle, tint, rng):
    # Each tiny pale flower emerges between three paper bracts.
    for i in range(3):
        a = angle + i * tau/3
        q = _offset(p, a, 0.019, rng.uniform(-0.006, 0.021))
        g.rod(PLANTS, "ef_leaf", p, q, 0.0013, 3)
        for j in range(3):
            _leaf(g, q, a + j*tau/3, rng.uniform(0.019, 0.033),
                  rng.uniform(0.008, 0.033), rng.choice(BLOOM[tint]), 0.43)
        g.mesh(PLANTS, "ef_bud", [q, _offset(q, a, 0.005, 0.01),
                                  _offset(q, a+1.4, 0.005, 0.009)], [(0, 1, 2)])


def _bush(g, root, rng, height, spread, tint=None, tree=False):
    """Bending leader, open side branches, terminal sprays and new leaves."""
    r = rng.uniform
    angle = r(0, tau)
    offset = r(0.04, 0.13) * spread
    p = root
    for i in range(3):
        a = angle + i * 1.3
        q = _offset(p, a, offset, height * (0.235 if tree else 0.081))
        g.rod(PLANTS, "ef_wood", p, q, height * (0.021 - i * 0.003), 7)
        p = q
    count = 14 if tree else 8
    for i in range(count):
        a = angle + i * 2.39996
        f = i / count
        d = spread * (1 - 0.52*f) * r(0.75, 1.04)
        rise = height * (r(0.05, 0.14) + 0.21*f if tree else r(0.27, 0.48) + 0.34*f)
        elbow = _offset(p, a + r(-0.54, 0.54), d*0.42, rise*0.6)
        g.rod(PLANTS, "ef_wood", p, elbow, 0.006 if tree else 0.004, 5)
        for side in (-1, 1):
            direction = a + side*r(0.24, 1.03)
            run, lift = d*r(0.43, 0.69), rise*r(0.20, 0.51)
            tip = _offset(elbow, direction, run, lift)
            g.rod(PLANTS, "ef_wood", elbow, tip, 0.0026, 4)
            for k in range(12 if tree else 9):
                t = (k + 1) / (12 if tree else 9)
                node = _offset(elbow, direction, run*t, lift*t)
                length = r(0.055, 0.109) * min(1.25, spread/0.23)
                colour = rng.choice(LEAVES[1:] if t > 0.84 else LEAVES[:3])
                _leaf(g, node, direction + k*2.4, length, length*r(-0.63, 0.72), colour)
            if tint and rng.random() < 0.66:
                _spray(g, tip, direction, tint, rng)


def _rosette(g, root, rng, size):
    for i in range(38):
        angle = i*2.39996
        t = i/38
        width = size*rng.uniform(0.056, 0.109)
        colour = rng.choice(LEAVES[:3] if t < 0.65 else LEAVES[1:])
        run = (1.14 - t)*size*rng.uniform(0.73, 1.18)
        rise = (0.34 + t)*size*rng.uniform(0.7, 1.25)
        verts = [root]
        for u, w in ((0.24, 0.74), (0.53, 1), (0.8, 0.57)):
            p = _offset(root, angle, u*run, rise*u + 0.39*size*sin(pi*u))
            verts.extend(_offset(p, angle + pi/2, s*w*width, s*width*0.34) for s in (-1, 1))
        verts.append(_offset(root, angle, run, rise))
        g.mesh(PLANTS, colour, verts, [(0, 1, 2), (1, 3, 4, 2), (3, 5, 6, 4), (5, 7, 6)])


def _stand(g, x, y, h):
    # Square tube frame, short legs and open stepped fretwork as in 00:49.
    def beam(x0, y0, z0, dx, dy, dz):
        g.box(RACKS, "ef_iron", (x + x0, y + y0, PAD + z0), (dx, dy, dz))

    beam(0, 0, h - 0.015, 0.392, 0.392, 0.03)
    for side in (-1, 1):
        v = side*0.175
        for sign in (-1, 1):
            beam(v, sign*0.175, (h - 0.03)/2, 0.019, 0.019, h - 0.03)
        for z in (0.054, h-0.08):
            beam(v, 0, z, 0.016, 0.334, 0.016)
            beam(0, v, z, 0.334, 0.016, 0.016)
        for sign in (-1, 1):
            z = 0.13 if sign == 1 else h-0.156
            beam(v, sign*0.072, z, 0.012, 0.19, 0.012)
            beam(v, sign*0.072, z+sign*0.037, 0.012, 0.012, 0.224)
            beam(sign*0.072, v, z, 0.19, 0.012, 0.012)
            beam(sign*0.072, v, z+sign*0.037, 0.012, 0.012, 0.224)
        beam(v, 0, (h-0.03)/2, 0.012, 0.012, h-0.286)
        beam(0, v, (h-0.03)/2, 0.012, 0.012, h-0.286)
    return PAD + h

def _bench(g, x, y, length, wall=False, stone=False):
    def box(mat, along, across, z, l, w, h):
        u, v = (along, across) if wall else (across, along)
        g.box(RACKS, mat, (x+u, y+v, PAD+z), (l, w, h) if wall else (w, l, h))

    height = 0.56 if stone else 0.226
    for sign in (-1, 1):
        box("ef_concrete", sign*(length/2-0.13), 0, (height-0.04)/2,
            0.086, 0.336, height-0.04)
    if stone:
        box("ef_concrete", 0, 0, height-0.02, length, 0.37, 0.04)
    else:
        for i in range(6):
            box("ef_stain" if i in (1, 4) else "ef_timber", 0,
                (i-2.5)*0.066, height-0.02, length, 0.059, 0.04)
    return PAD + height


def build(g):
    _palette(g)
    rng = Random(53047)

    def pot(x, y, floor, kind, r, height, plant, tint=None):
        root = _pot(g, x, y, floor, r, height, kind)
        if tint == "blade":
            _rosette(g, root, rng, plant)
        else:
            spread = min(0.313, r*1.4)
            _bush(g, root, rng, plant, spread, tint, tree=plant > 0.95)

    # 00:47–00:55, looking out of campus. Walk past the jade pot first.
    x = 4.96
    pot(x, 10.025, _stand(g, x, 10.025, 0.66), "jade", 0.183, 0.284, 0.49, "lilac")
    pot(x+0.13, 9.56, PAD, "china", 0.228, 0.345, 0.75)
    pot(x-0.097, 9.1, PAD, "charcoal", 0.22, 0.31, 0.91)
    pot(x+0.05, 8.61, PAD, "white", 0.18, 0.33, 0.71, "rose")
    for i, y in enumerate((7.32, 4.14)):
        top = _bench(g, x, y, 1.86)
        for j, kind in enumerate(("white", "white", "terracotta", "china")):
            pot(x, y+(j-1.5)*0.451, top, kind, 0.18, 0.368 if j < 2 else 0.243,
                rng.uniform(0.46, 0.8), ("coral" if i else "rose") if j == 1 else None)
    pot(x, 5.94, _stand(g, x, 5.94, 0.51), "white", 0.192, 0.295, 0.59)
    pot(x, 5.42, PAD, "china", 0.2, 0.35, 0.282, "blade")
    pot(x+0.063, 2.875, PAD, "charcoal", 0.179, 0.263, 0.49, "lilac")
    pot(x-0.04, 2.34, PAD, "white", 0.21, 0.404, 0.56)

    # 00:36, 00:46. Far pavement, staggered heights and gaps in the row.
    x = -5.90
    for i, y in enumerate((-0.38, 0.32, 1.06, 2.05, 2.88, 3.9, 4.67, 5.31, 6.41,
                           7.19, 7.94, 8.84, 9.76, 10.59, 11.34, 12.32, 13.11, 13.96)):
        cx = x + rng.uniform(-0.08, 0.08)
        top = _stand(g, cx, y, rng.uniform(0.54, 0.71)) if i in (4, 7, 10, 12, 15) else PAD
        kind = "terracotta" if i % 5 == 3 else "white"
        if i in (0, 1, 2):
            pot(cx, y, top, kind, 0.254, 0.405, 0.48, "blade")
        else:
            tint = (None, "rose", "coral", None, "lilac", None, "rose")[i % 7]
            pot(cx, y, top, kind, 0.186 if top > PAD else 0.236, 0.37,
                rng.uniform(0.49, 0.73) if top > PAD else rng.uniform(0.71, 0.94), tint)

    # 00:52–00:58. Stay clear of the west door's full arc. The short shelf
    # is moved round the rear corner as the survey and old jamb differ.
    y = 4.06
    pot(8.146, y, PAD, "white", 0.151, 0.296, 0.186, "blade")
    top = _bench(g, 8.83, y, 0.958, wall=True, stone=True)
    for i, kind in enumerate(("jade", "terracotta", "rim")):
        pot(8.52+i*0.307, y, top, kind, 0.123, 0.178, 0.283, "blade" if i == 2 else "rose")
    pot(9.61, y, PAD, "charcoal", 0.204, 0.264, 1.48)
    top = _bench(g, 10.6, y, 1.333, wall=True)
    pot(10.17, y, top, "terracotta", 0.123, 0.204, 0.34)
    pot(10.6, y, top, "china", 0.176, 0.291, 0.606)
    pot(11, y, top, "jade", 0.134, 0.185, 0.218, "blade")
    pot(11.566, y, PAD, "charcoal", 0.195, 0.285, 1.298)


def planter(g, x, y, z):
    """One 0.65 × 1.20 m median trough. z is the supporting road or island."""
    _palette(g)

    def box(mat, dx, dy, h, w, length, height):
        g.box("MedianTrough", "ef_" + mat, (x+dx, y+dy, z+h), (w, length, height))

    box("shadow", 0, 0, 0.025, 0.58, 1.13, 0.05)
    box("concrete", 0, 0, 0.251, 0.616, 1.166, 0.402)
    box("stone", 0, 0, 0.084, 0.635, 1.185, 0.041)
    box("soil", 0, 0, 0.456, 0.574, 1.124, 0.008)
    for s in (-1, 1):
        box("stone", 0.303*s, 0, 0.476, 0.044, 1.20, 0.048)
        box("stone", 0, 0.578*s, 0.476, 0.562, 0.044, 0.048)
        box("stone", 0, 0.585*s, 0.28, 0.51, 0.016, 0.25)
        for k in (-1, 1):
            box("stone", 0.31*s, 0.282*k, 0.28, 0.016, 0.516, 0.25)
    rng = Random(827 + round(x*100)*13 + round(y*100))
    for i, offset in enumerate((-0.37, 0.0, 0.37)):
        root = (x+rng.uniform(-0.078, 0.078), y+offset, z+0.46)
        _bush(g, root, rng, rng.uniform(0.36, 0.52), 0.178, ("coral", None, "rose")[i])
    for s in (-1, 1):
        for offset in (-0.25, 0.26):
            _rosette(g, (x+0.19*s, y+offset, z+0.46), rng, 0.154)
