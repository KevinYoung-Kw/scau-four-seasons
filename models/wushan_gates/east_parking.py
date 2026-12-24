# SPDX-License-Identifier: GPL-3.0-only
"""East gate parking study, dimensions in metres. Stall counts are estimates."""
from math import pi, sin, cos, tau
from random import Random

# The centre aisle has a level, unobstructed connection to the north-south drive.
GROUND = 0.005
WIDTH, DEPTH = 2.95, 5.65
ROWS = (7.35, 24.15)
AISLE = 18.35
THROAT = (14.60, 22.10)
SIDE = (-54.98, -9.6)
BAYS = [(-12.45 - i * WIDTH, y) for y in ROWS for i in range(13)]
# Display colours and occupancy only. No identification data from the footage.
DISPLAY = [
    (0, "sedan", "#eff2f0"), (1, "cove", "#555d64"), (3, "fastback", "#638695"),
    (7, "wagon", "#deded9"), (10, "sedan", "#1b2739"), (11, "hatch", "#f4eae3"),
    (13, "cove", "#ecf0ed"), (15, "sedan", "#e0e3eb"), (16, "fastback", "#ebedef"),
    (19, "so7", "#efc431"), (20, "hatch", "#e7bdbd"), (23, "wagon", "#383d43"),
]


def vehicles():
    return [(*BAYS[i], pi/2 if i < 13 else -pi/2, kind, col) for i, kind, col in DISPLAY]


def parking(g):
    from grounds import rect, pole, grate, lamp

    pad = g.material("paver_park", "#a09a91", 0.91)
    field = g.material("paver_dust", "#a7a098", 0.95)
    border = g.material("paver_parkline", "#ede6d4", 0.84)
    tyre = g.material("park_stop", "#343638", 0.76)
    yellow = g.material("park_stripe", "#e7b034", 0.54)
    edge = g.material("paver_silt", "#837865", 0.91)
    rnd = Random(323)
    rect(g, pad, SIDE[0], 0.75, SIDE[1], 27.02, GROUND, 0.19, "Lot")
    for j in range(2):
        for i in range(12):
            x = SIDE[0] + (i + 0.5) * 3.78
            y = 8.1 + 7.65*j
            rect(g, "road_tar", x-1.885, y, x+1.885, y+0.009, 0.0062, 0.002, "LotJoint")
    # Two rows. Leave the broad open centre as in the footage, with short,
    # faded parking tees and no through-lines in the manoeuvring area.
    for j, (x, y) in enumerate(BAYS):
        s = 1 if j >= 13 else -1
        start, end = y - s * DEPTH/2, y + s * DEPTH/2
        for side in ((-1, 1) if j % 13 == 0 else (-1,)):
            u = x + side * WIDTH/2
            for a, b in [(0, .94), (3.55, 5.6)]:
                rect(g, border, u - .033, start + s*a, u + .033, start + s*b,
                     .0073, .0027, "LotTees")
            rect(g, border, u-.21, start, u+.21, start+s*.064, .0074, .0029, "LotTees")
        # Two sloped rubber wheel stops per bay. Top below normal bumper height.
        for side in (-1, 1):
            cx = x + side*.78
            cy = end - s*.49
            for mat, lo, hi, off in [(tyre, -.31, .31, 0), (yellow, -.203, -.105, .001),
                                     (yellow, .105, .203, .001)]:
                section = [(-.094, .005), (.094, .005), (.094, .039),
                           (.05, .108), (-.05, .108), (-.094, .039)]
                v = [(cx+a, cy+b*(1+off*12), c+off) for a in (lo,hi) for b,c in section]
                fs = [(5,4,3,2,1,0), (6,7,8,9,10,11)] + [
                    (k,(k+1)%6,6+(k+1)%6,6+k) for k in range(6)]
                g.mesh("LotStops", mat, v, fs)
            for dx in (-.243, .243):
                pole(g, "metal", cx+dx, cy, .107, .114, .018, "LotStud", 8)
    # Pale aggregate where tyres reach the grass strip. Exposed seams and grit.
    for s, y in [(-1,4.35),(1,27.02)]:
        for i in range(300):
            x = rnd.uniform(-54.4,-9.85)
            a = rnd.uniform(0,tau)
            px, py = x, y+rnd.uniform(-.28,.27)
            r = rnd.uniform(.012,.091)
            g.box("LotAggregate", rnd.choice((field,edge,pad)),
                  (px,py,.0066+rnd.uniform(0,.001)), (r,.39*r,.002),a)
    for x in (-50.7, -27.45, -13.75):
        grate(g,x,12.18)
    for x,y in [(-52.9, 27.95),(-52.9, 2.12)]:
        lamp(g,x,y)
    verges(g)


def verges(g):
    """Mown shoulders, local patches of seed heads, limewash and irrigation tube."""
    from grounds import rect, pole
    rnd = Random(145)
    for x,y,u,v,z in [(-55,-9.95,-9.6,4.35,.021), (-55,27.02,-10.4,30.14,.119),
                       (-10.4,27.02,-9.6,30.14,.119), (-55,37.54,-9.6,58.65,.117),
                       (-9.6,-9.95,-8.32,14.6,.122), (-9.6,22.1,-8.32,26.04,.122)]:
        rect(g, "grass", x,y,u,v,z,.27,"LotVerge")
    for x in (-15.65,-25.8,-39.85,-49.1):
        pole(g,"frost",x,27.91,.11,.66,.048,"LotMarker",20)
        pole(g,"paint_ochre",x,27.91,.66,.727,.052,"LotMarker",20)
    hose = g.material("irrigation", "#25476b", .6)
    def tube(x):
        return (x, 30.114+.037*sin(x*2), .133)
    for k in range(160):
        g.rod("Irrigation", hose, tube(-52+k/4), tube(-52+(k+1)/4), .012, 7)
    colors = [g.material("verge_%s"%i,c,.88) for i,c in enumerate(
        ("#758c3e","#8c9939","#426338","#60823f","#998454","#588832"))]
    for k in range(4400):
        x = rnd.uniform(-52,-10.6)
        y = rnd.uniform(27.03,30.08) if k<3100 else rnd.uniform(1,4.32)
        z = .1185 if k<3100 else .021
        a = rnd.uniform(0,tau)
        for i in range(3):
            a += 2.09
            r = rnd.uniform(.013,.086)
            w = rnd.uniform(.004,.012)
            dx,dy = sin(a),cos(a)
            g.mesh("LotGrass",rnd.choice(colors),[(x-w*dx,y+w*dy,z),(x+w*dx,y-w*dy,z),
                   (x+r*dy,y+r*dx,z+rnd.uniform(.019,.079))],[(0,1,2)])


TREES = [(-11.95,28.86), (-18.34,29), (-23.37,28.8), (-29.76,29.1),
         (-35.91,28.82), (-42.21,29), (-48.18,28.7), (-53.57,28.9),
         (-12.74,2.08),(-19.14,2.23),(-24.75,1.79),(-32.35,2.13),
         (-38.16,2.56),(-43.25,2.19),(-50.1,2.64)]
