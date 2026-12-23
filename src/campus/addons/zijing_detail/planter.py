# SPDX-License-Identifier: MIT
"""西桥头减速带旁的分道花箱。按实拍 01:21–01:23 估算箱体和花冠尺寸。"""
from math import cos, sin, tau
from random import Random


def build(g, x, y, z):
    """Place one planter at its ground centre, long axis parallel to the road (+X)."""
    rng = Random(round(x*100)*997 + round(y*100))

    def point(u, v, h):
        return x+u, y+v, z+h

    def paint(name, color, roughness=.75):
        return g.mat('Planter.'+name, color, roughness)

    frame = paint('Frame', '58282b')
    wood = paint('Wood', '893b36')
    grain = paint('Grain', 'a95042')
    red = paint('Red', 'c43731', .41)
    white = paint('Reflector', 'f6ecdc', .32)
    green = paint('Plate', '409581', .45)
    shade = paint('Shade', '344921')
    leaf = paint('Leaf', '628338')
    bloom = [paint('Berry', 'ae366a'), paint('Rose', 'd94881'), paint('Pink', 'e782a8')]

    # The inset base is also visible through the seams between the five boards.
    g.box(frame, point(0, 0, .26), (.581, .421, .52))
    g.box(frame, point(0, 0, .517), (.627, .467, .026))
    for i in range(5):
        h = .076 + .095*i
        g.box(wood, point(0, 0, h), (.604, .444, .088))
        for s in (-1, 1):
            for v in (-.024, .015):
                a = rng.uniform(-.26, -.08)
                b = rng.uniform(.04, .26)
                # Tapered grain along each plank, wound towards the kerb or road.
                g.tri(grain, point(s*a, s*.2228, h+v), point(s*a, s*.2228, h+v+.006),
                      point(s*b, s*.2228, h+v+.003))

    for s in (-1, 1):
        # A small green panel is visible, but there is no legible lettering.
        g.box(frame, point(s*.305, 0, .361), (.013, .247, .119))
        g.box(green, point(s*.312, 0, .361), (.004, .232, .104))
        for side in (-1, 1):
            v = side*.214
            g.box(frame, point(s*.294, v, .26), (.032, .032, .50))
            g.box(red, point(s*.311, v, .26), (.004, .028, .465))
            for j in range(5):
                h = .049 + j*.088
                a, b = v-s*.014, v+s*.014
                g.quad(white, point(s*.3138, a, h), point(s*.3138, b, h+.022),
                       point(s*.3138, b, h+.060), point(s*.3138, a, h+.038))

    # A closed canopy under the leaves keeps the silhouette full at a distance.
    previous = []
    for radius, h in ((.72, .515), (1., .61), (.93, .69), (.66, .751), (.29, .787)):
        ring = []
        for j in range(16):
            t = j*tau/16
            r = radius*rng.uniform(.96, 1.04)
            ring.append(point(.312*r*cos(t), .236*r*sin(t), h+rng.uniform(-.008, .008)))
        if previous:
            for j in range(16):
                g.quad(shade, previous[j-1], previous[j], ring[j], ring[j-1])
        else:
            g.add(shade, ring, [tuple(reversed(range(16)))])
        previous = ring
    g.add(shade, previous, [tuple(range(16))])

    for j in range(60):
        t = j*tau/60
        h = rng.uniform(.56, .68)
        a, b = cos(t), sin(t)
        base = point(.263*a, .19*b, h)
        tip = point(.362*a, .288*b, h+rng.uniform(-.034, .058))
        left = point(.322*a-.026*b, .248*b+.026*a, h+.014)
        right = point(.322*a+.026*b, .248*b-.026*a, h+.014)
        g.tri(leaf, base, right, tip)
        g.tri(rng.choice((leaf, shade)), base, tip, left)

    # Five-lobed flowers in staggered rings, tilting from horizontal to upright.
    for n, radius, height, tilt in ((27, 1., .656, .30), (24, .88, .718, .74),
                                    (18, .65, .76, 1.06), (11, .36, .787, 1.31),
                                    (3, .1, .80, 1.54)):
        phase = rng.random()*tau
        for j in range(n):
            a = phase + (j+rng.uniform(-.22, .22))*tau/n
            u, v = .323*radius*cos(a), .248*radius*sin(a)
            h = height+rng.uniform(-.016, .016)
            size = rng.uniform(.033, .055)
            start = rng.random()*tau
            ring = []
            for k in range(10):
                t = start+k*tau/10
                r = size if k%2 else size*.62
                lateral = r*cos(t)
                radial = -r*sin(t)*sin(tilt)
                ring.append(point(u+radial*cos(a)-lateral*sin(a),
                                  v+radial*sin(a)+lateral*cos(a), h+r*sin(t)*cos(tilt)))
            centre = point(u-.023*cos(tilt)*cos(a), v-.023*cos(tilt)*sin(a), h-.023*sin(tilt))
            # Connect even the highest blooms to the irregular foliage below.
            g.tri(leaf, centre, point(.76*u-.007*sin(a), .76*v+.007*cos(a), h-.074),
                  point(.76*u+.007*sin(a), .76*v-.007*cos(a), h-.074))
            g.add(rng.choice(bloom), [centre]+ring, [(0, k+1, (k+1)%10+1) for k in range(10)])
