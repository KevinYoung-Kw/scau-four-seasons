# SPDX-License-Identifier: MIT
"""One inset parking apron for the existing race car, clear of the new walk.
This bay is a game adaptation, not part of the photographic survey.
"""
from collections import defaultdict
import numpy as np

from approach import axis, base, edge, profile67
from mesh import DATUM


def apron():
    batches = defaultdict(list)

    def quad(key, a, b, c, d):
        batches[key].extend(((a, b, c), (a, c, d)))

    def border(x):
        lift = .128*profile67.ease(259, 261, x)
        return (x, base(x, -edge(x))-DATUM+lift, -axis(x)+edge(x)+1.72)

    def point(x, z):
        # Drop the short end ramps towards the verge.
        rise = max(0., 261.5-x, x-267.)
        return (x, 3.12-.060*rise, z)

    def bottom(p):
        return p[0], 2.42, p[2]

    for i in range(22):
        x = 259+i*.5
        X = x+.5
        a, b = border(x), border(X)
        c, d = point(x, 492.68), point(X, 492.68)
        e, f = point(x, 496.26), point(X, 496.26)
        quad('paving', a, c, d, b)
        quad('paving', c, e, f, d)
        quad('edge', e, bottom(e), bottom(f), f)
        # Close the apron at its two ends right up to the walk.
        if i in (0, 21):
            u, v, w = (a, c, e) if i == 0 else (f, d, b)
            for start, end in ((u, v), (v, w)):
                quad('edge', start, bottom(start), bottom(end), end)
    # Painted corners are strictly visual, never bumps under the wheels.
    for x, dx in ((260.91, .56), (266.7, -.56)):
        for z, dz in ((492.84, .38), (495.46, -.38)):
            def mark(u, v):
                a, h, b = point(x+u, z+v)
                return a, h+.006, b
            w, t = np.sign(dx)*.07, np.sign(dz)*.07
            quad('line', mark(0, 0), mark(0, t), mark(dx, t), mark(dx, 0))
            quad('line', mark(0, t), mark(0, dz), mark(w, dz), mark(w, t))
    return batches


def graphics():
    for key, triangles in apron().items():
        colour = {'line': [.80, .76, .61], 'paving': [.167, .175, .163],
                  'edge': [.38, .34, .30]}[key]
        p = np.asarray(triangles)
        normals = np.cross(p[:, 1]-p[:, 0], p[:, 2]-p[:, 0])
        normals[normals[:, 1] < 0] *= -1
        normals /= np.linalg.norm(normals, axis=1)[:, None]
        yield ('Layby.'+key, dict(baseColorFactor=colour+[1.], metallicFactor=0, roughnessFactor=.86),
               p.reshape(-1, 3)+[0, DATUM, 0], np.repeat(normals, 3, axis=0),
               np.arange(3*len(triangles)).reshape(-1, 3))
