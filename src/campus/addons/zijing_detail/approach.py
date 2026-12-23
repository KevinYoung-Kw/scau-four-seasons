# SPDX-License-Identifier: MIT
"""West landing, including the broad speed hump visible at 01:22 in the survey."""
from bisect import bisect_right
from pathlib import Path
import sys

from mesh import DATUM, position, source
import planter

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'ride69' / 'road'))
import profile67

START, END = 259., 307.
HUMP = 282.0       # estimated between the first roadside planters
SKEW = .008733     # perpendicular to the west approach, not to the bridge
HALF = profile67.PAINT_HALF

# 0bdcd52. Top of asphalt, excluding old dashed paint. X east, mm in the
# engine datum at offsets -6.75, -3.50, 0, +3.50, +6.75 m north of road axis.
SURVEY = [
    (259, 2959, 2967, 2973, 2978, 2972),
    (260, 2971, 2979, 2985, 2990, 2983),
    (262, 2989, 2995, 3001, 3004, 2997),
    (265, 2986, 2993, 2999, 3009, 2992),
    (268, 2959, 2964, 2972, 2980, 2967),
    (271, 2916, 2918, 2928, 2933, 2929),
    (274, 2864, 2865, 2870, 2885, 2875),
    (277, 2808, 2815, 2818, 2834, 2825),
    (280, 2757, 2768, 2777, 2785, 2784),
    (282, 2739, 2747, 2759, 2767, 2762),
    (284, 2722, 2732, 2740, 2754, 2753),
    (287, 2719, 2727, 2740, 2747, 2740),
    (290, 2722, 2736, 2747, 2755, 2754),
    (293, 2754, 2763, 2772, 2777, 2770),
    (296, 2787, 2793, 2798, 2806, 2800),
    (299, 2822, 2827, 2833, 2836, 2831),
    (302, 2851, 2859, 2869, 2872, 2868),
    (305, 2875, 2892, 2912, 2913, 2910),
    (306, 2886, 2903, 2926, 2927, 2932),
]
XS = [r[0] for r in SURVEY]


def link(x):
    return profile67.ease(296, END, x)


def axis(x):
    # OSM ways 853584766 and 852603759. Blend to the surveyed abutment.
    z = .5*(480.31+(x-293.45)*1.75/169.59 + 487.22+(x-294.06)*1.43/200.06)
    return -z + link(x)*(source.median(x)+z)


def edge(x):
    return 7.0 - 1.35*link(x)


def lane(x, kind):
    return (1.72, 5.20-.65*link(x), 7.83-.85*link(x))[kind]


def base(x, d):
    if x >= END:
        return position(END, d)[2]
    distances = (-6.75, -3.50, 0., 3.50, 6.75)
    j = max(1, min(4, bisect_right(distances, d)))
    f = max(0, min(1, (d-distances[j-1])/(distances[j]-distances[j-1])))

    def sample(row):
        return DATUM + (row[j]*(1-f) + row[j+1]*f)*.001

    # Clear the two 20 mm paint strips of the old WSP road, easing to
    # the original cut surface at each end of this removable overlay.
    offset = .009 + .023*profile67.ease(259, 260.5, x)
    i = max(1, bisect_right(XS, x))
    lo = sample(SURVEY[i-1])+offset
    if i == len(XS):
        return lo + (position(END, d)[2]-lo)*(x-XS[-1])/(END-XS[-1])
    return lo + (sample(SURVEY[i])+offset-lo)*(x-XS[i-1])/(XS[i]-XS[i-1])


def rise(x, d):
    # The final 0.95 m next to each kerb stays flat. The inner shoulder
    # falls continuously over 1.10 m, matching the engine collision skin.
    return profile67.road(x-HUMP-SKEW*d) * profile67.ease(6.05, 4.95, abs(d))


def point(x, d, h=0):
    return (x, axis(x)+d, base(x,d)+rise(x,d)+h)


def paved(g):
    # The hump replaces the pavement in its footprint. Yellow and charcoal
    # fields share the same profile and edges. No coplanar marking planes.
    g.mat('Hump.Charcoal', '545256', .84)
    g.mat('Hump.Yellow', 'efb342', .76)
    g.mat('Hump.Ochre', 'e5a943', .82)
    g.mat('Hump.Worn', 'edb858', .80)
    g.mat('Approach.Asphalt', '6a686b', .86)
    g.mat('Approach.Walk', 'bcb4aa', .85)
    g.mat('Approach.Kerb', 'cec6b9', .86)
    g.mat('Approach.Joint', '797371', .87)

    # About eleven yellow intervals span both carriageways in the footage.
    fields = [-7., -6.78, -3.5, 0., 3.5, 6.78, 7.]
    for k in range(-5, 6):
        fields.extend((1.26*k-.63, 1.26*k))
    for i in range(9):
        for side in (-1,1):
            fields.append(side*(4.95+1.1*i/8))
    fields = sorted({round(f, 7) for f in fields})
    stations = sorted(set([START+i/2 for i in range(97) if abs(START+i/2-HUMP)>HALF] +
                          [HUMP+i*HALF/45 for i in range(-45,46)]))
    def vertex(t, field):
        d = field*edge(t)/7.
        x = t + SKEW*d*profile67.ease(1.8, 1., abs(t-HUMP))
        return point(x,d)

    for a, b in zip(stations, stations[1:]):
        for lo, hi in zip(fields, fields[1:]):
            key = 'Approach.Asphalt'
            if abs((a+b)*.5-HUMP) < HALF:
                k = ((lo+hi)*.5+.63)/1.26
                key = 'Hump.Charcoal'
                if k % 1 < .5 and -5 <= k < 6:
                    key = ('Hump.Yellow','Hump.Worn','Hump.Yellow','Hump.Ochre')[int(k//1)%4]
            g.quad(key, vertex(a,lo), vertex(b,lo), vertex(b,hi), vertex(a,hi))

    for s in [-1,1]:
        for i in range(96):
            a, b = START+i*.5, START+(i+1)*.5

            def foot(x, u, v=0.):
                d = s*(edge(x)+u)
                lift = .128*profile67.ease(307,303,x)*profile67.ease(259,261,x)
                return (x,axis(x)+d,base(x,s*edge(x))+lift+v)

            def line(u, v):
                return [foot(a,u,v),foot(b,u,v)]

            for u,v,t,w,key in [(0,-.15,0,-.012,'Kerb'),(0,-.012,.012,0,'Kerb'),
                                (.012,0,.19,0,'Kerb'),(.19,0,1.72,0,'Walk'),
                                (1.72,0,1.72,-.21,'Kerb')]:
                verts = line(u,v)+line(t,w)[::-1]
                g.quad('Approach.'+key, *(verts if s>0 else verts[::-1]))
            if i%2==0 and 261 < a < 304:
                g.beam('Approach.Joint',foot(a,.19),foot(a,1.72),.009,.003)
        # Expansion of the vehicle lane ends at the bridge's inner posts.
        samples = sorted(set([START+i*.25 for i in range(193) if abs(START+i*.25-HUMP)>1.2] +
                             [HUMP+i*.02 for i in range(-60,61)]))
        for a,b in zip(samples, samples[1:]):
            def stripe(x, d):
                return point(x, s*(3.53-.265*link(x))+d, .004)
            g.quad('Paint.White',stripe(a,-.066),stripe(b,-.066),stripe(b,.066),stripe(a,.066))
        for x in ([262.,270.,278.,292.] if s>0 else [263.,271.,278.5,285.]):
            d = s*3.96
            planter.build(g, x, axis(x)+d, base(x,d)-.005)

    for mid in [261,268,275,282,289,296,303]:
        for i in range(-80,80):
            a, b = mid+i*.02, mid+(i+1)*.02
            g.quad('Paint.Amber',point(a,-.065,.004),point(b,-.065,.004),
                   point(b,.065,.004),point(a,.065,.004))
    # White arrow on the opposing lane at 01:18.
    for i in range(28):
        x = 298+i*.1
        g.quad('Paint.White',point(x,-1.815,.005),point(x+.1,-1.815,.005),
               point(x+.1,-1.625,.005),point(x,-1.625,.005))
    for u in [-1,1]:
        g.tri('Paint.White',point(301.85,-1.72,.006),point(300.43,-1.72+u*.5,.006),
              point(300.75,-1.72,.006))
