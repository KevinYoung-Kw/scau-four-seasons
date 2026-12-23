# SPDX-License-Identifier: MIT
"""紫荆桥藤架与弯臂灯。实拍约 50–78 秒，由东向西，右手为北。

按视频估计柱距和高度。绿槽内生长的藤按跨使用固定种子；西端北侧
保留较密的顶叶，其余段露出枝条、系线及横梁。单位为米。
"""
from math import cos, hypot, sin, tau
from random import Random


WEST, EAST, BAYS = 311.1, 555.5, 82
PITCH = (EAST - WEST) / BAYS
INNER, BED, OUTER = 3.53, 5.91, 7.68


def _materials(g):
    for key, color, rough, metal in (
        ('Trellis.Jade', '#88afa4', .52, .22),
        ('Trellis.Faded', '#9bb9ae', .62, .15),
        ('Trellis.Dark', '#608c80', .65, .23),
        ('Trellis.LowerRail', '#a5beb0', .51, .18),
        ('Trellis.Steel', '#49403a', .68, .32),
        ('Trellis.Rust', '#694639', .84, .08),
        ('Trellis.Wire', '#4e4843', .53, .42),
        ('Trellis.Stone', '#a0998e', .94, 0),
        ('Trellis.Pale', '#afa99e', .91, 0),
        ('Trellis.Sill', '#817e76', .92, 0),
        ('Trellis.Seam', '#69645e', .96, 0),
        ('Trellis.Nut', '#87847d', .46, .64),
        ('Vine.Bark', '#433327', .96, 0),
        ('Vine.Shoot', '#5f4935', .94, 0),
        ('Vine.Green', '#687239', .83, 0),
        ('Vine.Olive', '#94a34e', .86, 0),
        ('Vine.Gold', '#b9ad5e', .82, 0),
        ('Vine.Shade', '#475a34', .89, 0),
        ('Lamp.White', '#dddfd9', .42, .24),
        ('Lamp.Collar', '#979e99', .52, .4),
        ('Lamp.Shade', '#505451', .57, .26),
        ('Lamp.Lens', '#d6dedb', .25, .09),
    ):
        g.mat(key, color, rough, metal)


def _join(g, mat, lower, upper):
    for i in range(len(lower)):
        g.quad(mat, lower[i-1], lower[i], upper[i], upper[i-1])


def _foot(g, x, d, rng):
    """Square concrete socket. Only the bearing face follows the road pitch."""
    stone = rng.choice(('Trellis.Stone', 'Trellis.Stone', 'Trellis.Pale'))
    px, py, pz = g.p(x, d)
    previous = None
    for width, height, mat in (
        (.159, -.003, 'Trellis.Sill'), (.159, .113, 'Trellis.Sill'),
        (.157, .121, 'Trellis.Seam'), (.157, .328, stone),
        (.151, .339, stone), (.151, .350, 'Trellis.Sill'),
    ):
        w, a = width, width - .016
        corners = ((-a, -w), (a, -w), (w, -a), (w, a),
                   (a, w), (-a, w), (-w, a), (-w, -a))
        ring = [(px+u, py+v, pz+height if previous else g.p(x+u, d+v, height)[2])
                for u, v in corners]
        if previous:
            _join(g, mat, previous, ring)
        else:
            for i in range(1, len(ring)-1):
                g.tri(mat, ring[0], ring[i+1], ring[i])
        previous = ring
    for i in range(1, len(previous)-1):
        g.tri(stone, previous[0], previous[i], previous[i+1])
    g.box('Trellis.Rust', (px, py, pz+.356), (.176, .176, .012))
    for u in (-.065, .065):
        for v in (-.065, .065):
            g.rod('Trellis.Nut', (px+u, py+v, pz+.362), (px+u, py+v, pz+.377), .011, 6)


def _support(g, x, sign, rng):
    """The lower rail runs along the motor lane, not across either entrance."""
    post = rng.choice(('Trellis.Jade',)*5 + ('Trellis.Faded', 'Trellis.Dark'))
    d, b = sign*INNER, sign*BED
    _foot(g, x, d, rng)
    g.rod(post, g.p(x, d, .36), g.p(x, d, 2.915), .049, 12)
    g.rod('Trellis.Dark', g.p(x, d, .36), g.p(x, d, .399), .056, 10)
    g.rod('Trellis.Dark', g.p(x, b, .373), g.p(x, b, 2.915), .043, 9)
    g.beam('Trellis.Steel', g.p(x, d-.052*sign, 2.948),
           g.p(x, OUTER*sign, 2.948), .068, .086)
    # Short knee at the planter, above the clear zone of the outer footway.
    g.beam('Trellis.Dark', g.p(x, b, 2.53), g.p(x, b+.63*sign, 2.918), .036, .04)


def _roof(g, x, end, sign, rng):
    d = sign*INNER
    g.rod('Trellis.LowerRail', g.p(x, d, .529), g.p(end, d, .529), .028, 9)
    # Longitudinal purlins, flat cross straps, then a lighter mesh of tie wires.
    for off in (INNER, 4.72, BED, 6.78, OUTER-.03):
        mat = 'Trellis.Steel' if rng.random() < .74 else 'Trellis.Rust'
        g.beam(mat, g.p(x, off*sign, 3.01), g.p(end, off*sign, 3.01), .054, .042)
    for i in range(1, 8):
        at = x + i*(end-x)/8
        a, b = g.p(at, d, 2.987), g.p(at, sign*(OUTER-.03), 2.987)
        if i % 2:
            g.rod('Trellis.Wire', a, b, .004, 4)
        else:
            g.beam('Trellis.Rust', a, b, .027, .014)
    for i in (1, 2, 4, 5, 7, 8, 10, 11):
        off = sign*(INNER+(OUTER-INNER)*i/12)
        g.rod('Trellis.Wire', g.p(x, off, 3.004), g.p(end, off, 3.004), .004, 4)


def _unit(a):
    length = hypot(*a)
    return tuple(c/length for c in a)


def _cross(a, b):
    return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])


def _cane(g, points, radius, mat, n=4):
    """Transport a tapering bark profile up a stem and over the pergola."""
    axis, previous = (0., 1., 0.), None
    for i, p in enumerate(points):
        a, b = points[max(i-1, 0)], points[min(i+1, len(points)-1)]
        tangent = _unit(tuple(t-s for s, t in zip(a, b)))
        perp = _unit(_cross(tangent, axis))
        axis = _cross(perp, tangent)
        r = radius*(1-.75*i/(len(points)-1))
        ring = [tuple(w+r*(cos(k*tau/n)*u+sin(k*tau/n)*v)
                      for w, u, v in zip(p, axis, perp)) for k in range(n)]
        if previous:
            _join(g, mat, previous, ring)
        previous = ring
    for j in range(1, n-1):
        g.tri(mat, previous[0], previous[j], previous[j+1])


def _foliage(g, origin, rng, spread, count):
    x, y, z = origin
    for _ in range(count):
        angle = rng.random()*tau
        dx, dy = cos(angle), sin(angle)
        length = spread*rng.uniform(.55, 1.25)
        width = .26*length
        height = length*rng.uniform(.12, .89)
        peak = z+height*.71
        tip = (x+dx*length, y+dy*length, z+height*.64)
        sx, sy = x+dx*length*.45, y+dy*length*.45
        left = (sx-dy*width, sy+dx*width, peak)
        right = (sx+dy*width, sy-dx*width, peak)
        mid = (sx, sy, peak+width*.35)
        mat = rng.choice(('Vine.Green', 'Vine.Olive', 'Vine.Gold', 'Vine.Shade', 'Vine.Green'))
        g.quad(mat, origin, right, tip, mid)
        g.quad(mat, origin, mid, tip, left)


def _vines(g, x, sign, rng):
    # The pale new growth clusters on the right when heading west, at 69–76 s.
    growth = max(0., min(1., (403-x)/53)) * (1. if sign == 1 else .24)
    for _ in range(5):
        root = g.p(x+rng.uniform(.1, PITCH-.1), sign*(BED+rng.uniform(-.08, .08)), .374)
        _foliage(g, root, rng, .13, 6)

    for k in range(3):
        phase, freq = rng.random()*tau, rng.uniform(5, 10)
        u = x+PITCH*(.18+.32*k)+rng.uniform(-.19, .19)
        lean = rng.uniform(-.45, .45)
        points = []
        for j in range(11):
            t = j/10
            at = u+lean*t+.17*sin(t*freq+phase)+rng.uniform(-.051, .051)
            off = BED+.12*cos(t*freq+phase)
            points.append(g.p(at, sign*off, .368+t*2.675))
        _cane(g, points, rng.uniform(.021, .037), 'Vine.Bark', 5)

        for j in (3, 5, 7, 9):
            # Bare side shoots climb in the plane of the planting bed.
            a, _, _ = points[j]
            bend = rng.choice((-1, 1))*rng.uniform(.23, .75)
            side = [points[j]]
            for t in (.2, .48, .75, 1.):
                at = max(WEST, min(EAST, a+t*bend+.058*sin(10*t+phase)))
                off = BED+rng.uniform(-.085, .085)
                height = .368+.2675*j+t*min(.86, .2675*(10-j))
                side.append(g.p(at, off*sign, height))
            _cane(g, side, .010, 'Vine.Shoot', 3)
            if rng.random() < .10+.13*growth:
                _foliage(g, side[-1], rng, .118, 5)

        # Alternate runs above the cycle track and the footway. The sagging
        # twigs stay above the traffic envelope even at the ends of the arch.
        reach = INNER+.08 if k == 0 else OUTER-.16
        crown = [points[-1]]
        for j in range(1, 10):
            t = j/9
            at = u+lean*(1-t)+.16*sin(t*freq+phase)
            off = BED+(reach-BED)*t
            crown.append(g.p(at, sign*off, 3.032+rng.uniform(-.060, .039)))
        _cane(g, crown, .016, 'Vine.Bark')
        for j in (2, 5, 7, 9):
            if rng.random() < .15+growth*.80:
                _foliage(g, crown[j], rng, .175, 9)
        if k == 0 and rng.random() < .09+.9*growth:
            over = [crown[-1]]
            for j in range(1, 8):
                at = x+PITCH*(.32+.08*j)
                over.append(g.p(at, sign*(INNER+.11+.058*cos(j)), 3.048+.083*sin(j+phase)))
            _cane(g, over, .011, 'Vine.Shoot', 3)
            for p in over[1:]:
                _foliage(g, p, rng, .164, 9)


def _lamp(g, x, sign):
    """White single arm, curved strut with two ties and a flat dark head."""
    px, py, pz = g.p(x, 6.02*sign)

    def p(inward, h):
        return px, py-sign*inward, pz+h

    g.rod('Lamp.Collar', p(0, .374), p(0, .47), .114, 12)
    g.rod('Lamp.White', p(0, .47), p(0, 2.18), .081, 12)
    g.rod('Lamp.Collar', p(0, 2.18), p(0, 2.224), .083, 12)
    g.rod('Lamp.White', p(0, 2.224), p(0, 7.64), .059, 12)
    g.rod('Lamp.Collar', p(0, 7.64), p(0, 7.68), .067, 12)
    curve = [p(1.98*t*t, 6.27+1.46*(2*t-t*t)) for t in (i/10 for i in range(11))]
    for a, b in zip(curve, curve[1:]):
        g.rod('Lamp.White', a, b, .039, 8)
    for i in (4, 6):
        g.rod('Lamp.White', p(0, curve[i][2]-pz), curve[i], .021, 7)
    g.box('Lamp.Shade', p(2.14, 7.733), (.268, .476, .101))
    g.box('Lamp.Lens', p(2.15, 7.673), (.209, .355, .025))


def build(g):
    _materials(g)
    for sign in (-1, 1):
        for i in range(BAYS+1):
            rng = Random(1374 + i + 200*sign)
            x = WEST+i*PITCH
            _support(g, x, sign, rng)
            if i != BAYS:
                _roof(g, x, x+PITCH, sign, rng)
                _vines(g, x, sign, rng)
        for i in range(1, BAYS, 10):
            _lamp(g, WEST+min(i+.25, BAYS-1.25)*PITCH, sign)
