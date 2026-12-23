# SPDX-License-Identifier: MIT
"""Metric mesh batches for the video survey. +X east, +Y north, +Z up."""
from collections import defaultdict
from math import cos, sin, tau, sqrt
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build_zijing as source

WEST, EAST = 311.06, 555.55
DATUM = 6.13


# Visible WSP landings in 0bdcd52, in engine metres. Only blend the short
# transition. A roadHeight lookup in the middle would land on the road below.
def toe(x, d, z):
    if 309 <= x <= 557.5:
        return z
    offsets = (-7.78, -6.9, -5.65, -4.55, -3.53, -1.72, 0., 1.72, 3.53, 4.55, 5.65, 6.9, 7.78)
    if x < 309:
        samples = (2.882,2.894,2.906,2.915,2.919,2.927,2.940,2.942,2.958,2.952,2.952,2.954,2.932)
        t = (309-x)/2
    else:
        samples = (3.355,3.304,3.266,3.260,3.268,3.254,3.253,3.258,3.241,3.221,3.168,3.102,3.082)
        t = (x-557.5)/1.5
    j = next((i for i in range(1,len(offsets)) if d <= offsets[i]),len(offsets)-1)
    u = (d-offsets[j-1])/(offsets[j]-offsets[j-1])
    target = DATUM + samples[j-1]*(1-u) + samples[j]*u + .006
    # The footway has a level landing across its usable width, even where
    # the survey triangles immediately outside fall away to the shoulder.
    if abs(d)>5.65:
        landing = DATUM + samples[1 if d<0 else -2] + .006
        target = target+(landing-target)*min(1,(abs(d)-5.65)/.75)
    t = min(1, t)
    # The WSP approach bows above a simple linear blend by up to 23 mm
    # west and 10 mm east. Clear it without lifting either endpoint or
    # changing the support under the footway beyond the planting bed.
    bow = (.029 if x < 309 else .017) * 4*t*(1-t)
    return z + t*(target-z) + bow*min(1, max(0, (6.17-abs(d))/.52))


def position(x, d, h=0):
    """d is signed distance north of the survey median. No ground ray under the viaduct."""
    y = source.median(x) + d
    side = 'north' if d > 0 else 'south'
    z = source.deck(x, y, side)
    # Remove the small vertical step hidden by the former central barrier.
    if abs(d) < .35:
        mid = sum(source.deck(x, y, s) for s in source.PIERS) / 2
        z = mid + (z-mid)*abs(d)/.35
    return (x, y, toe(x,d,z)+h)


def original():
    parts = source.geometry()
    if source.signature(parts) != source.WEBGL_SHA256:
        raise ValueError('The R74.3 bridge changed. Check positions and materials before rebuilding.')
    for part in parts:
        points = [tuple(o+s*k for o, s, k in zip(source.ORIGIN, source.STEP, v))
                  for v in part['vertices']]
        yield part['name'], part['material'], points, part['faces']


def frame(a, b):
    x, y, z = (v-u for u, v in zip(a, b))
    size = sqrt(x*x + y*y + z*z)
    if size < 1e-7:
        raise ValueError('zero length beam')
    u = sqrt(x*x + y*y)
    i, j = (-y/u, x/u) if u > 1e-9 else (1., 0.)
    return (i, j, 0.), (-z*j/size, z*i/size, u/size)


class Mesh:
    p = staticmethod(position)

    def __init__(self):
        self.materials = {}
        self.batches = defaultdict(lambda: ([], []))

    def mat(self, key, hexstr, roughness=.7, metallic=0):
        self.materials[key] = (hexstr.lstrip('#'), roughness, metallic)
        return key

    def add(self, key, verts, faces):
        points, polys = self.batches[key]
        n = len(points)
        points.extend(verts)
        polys.extend(tuple(n+i for i in f) for f in faces)

    def tri(self, key, a, b, c):
        self.add(key, (a,b,c), [(0,1,2)])

    def quad(self, key, a, b, c, d):
        self.add(key, (a,b,c,d), [(0,1,2,3)])

    def prism(self, key, a, b, cross):
        p, q = frame(a, b)
        n = len(cross)
        offsets = [tuple(u*i+v*j for i, j in zip(p,q)) for u, v in cross]
        verts = [(x+dx, y+dy, z+dz) for x,y,z in (a,b) for dx,dy,dz in offsets]
        faces = [tuple(reversed(range(n))), tuple(range(n,2*n))]
        faces.extend((i, (i+1)%n, (i+1)%n+n, i+n) for i in range(n))
        self.add(key, verts, faces)

    def rod(self, key, a, b, radius, n=8):
        self.prism(key, a, b, [(radius*cos(tau*i/n),radius*sin(tau*i/n)) for i in range(n)])

    def beam(self, key, a, b, width, height):
        w, h = width/2, height/2
        self.prism(key, a, b, [(-w,-h),(w,-h),(w,h),(-w,h)])

    def box(self, key, center, dimensions):
        x, y, z = center
        u, v, w = dimensions
        self.beam(key, (x-u*.5,y,z), (x+u*.5,y,z), v, w)

    def ribbon(self, key, a, b, d0, d1, h=0, step=1.18):
        """Strip following the deck, including the asymmetric transition at each end."""
        from math import ceil
        n = max(1,ceil((b-a)/step))
        d0, d1 = sorted((d0,d1))
        crosses = [(d0,d1)]
        splits = (-.35,0,.35)
        if a < 310 or b > 556:
            splits = (-6.9,-6.40,-4.55,-3.53,-1.72,-.35,0,.35,1.72,3.53,4.55,6.40,6.9)
        for split in splits:
            low, high = crosses[-1]
            if low < split < high:
                crosses[-1:] = [(low,split),(split,high)]
        for i in range(n):
            x = a+(b-a)*i/n
            X = a+(b-a)*(i+1)/n
            for low, high in crosses:
                self.quad(key,self.p(x,low,h),self.p(X,low,h),self.p(X,high,h),self.p(x,high,h))
