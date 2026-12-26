# SPDX-License-Identifier: MIT
"""Drape the R74.4 survey over the signed in-game road. No terrain or bridge replacement."""
from collections import defaultdict

import numpy as np
from scipy.ndimage import map_coordinates

import config as C


def normal(t):
    n = np.cross(t[:, 1]-t[:, 0], t[:, 2]-t[:, 0])
    return n/np.linalg.norm(n, axis=1).clip(1e-10)[:, None]


class Tops:
    """Spatial index of XZ triangles. Sample the upper face even at material seams."""
    def __init__(self, faces):
        self.cells = defaultdict(list)
        t = np.asarray(faces)
        matrix = np.concatenate([t[:, :, [0, 2]], np.ones((*t.shape[:2], 1))], axis=2)
        ok = abs(np.linalg.det(matrix)) > 1e-8
        xz, self.y = matrix[ok], t[ok, :, 1]
        self.weights = np.linalg.inv(xz).transpose(0, 2, 1)
        for i, f in enumerate(xz):
            (a, c), (b, d) = np.floor([f[:, :2].min(0)/4, f[:, :2].max(0)/4]).astype(int)
            for u in range(a, b+1):
                for v in range(c, d+1):
                    self.cells[u, v].append(i)

    def sample(self, x, z, fallback):
        x, z, base = np.broadcast_arrays(x, z, fallback)
        a = np.column_stack([x.ravel(), z.ravel(), np.ones(x.size)])
        out = base.astype(float).ravel().copy()
        cells = np.floor(a[:, :2]/4).astype(int)
        stride = 256
        key = cells[:, 0]*stride+cells[:, 1]
        for k in np.unique(key):
            ids = self.cells.get(divmod(k, stride))
            if not ids:
                continue
            ii, = np.where(key == k)
            w = self.weights[ids] @ a[ii].T
            values = (w*self.y[ids, :, None]).sum(axis=1)
            values[w.min(1) < -1e-5] = -np.inf
            values = values.max(0)
            ok = np.isfinite(values)
            out[ii[ok]] = values[ok]
        return out.reshape(x.shape)


def cross_section(x, z):
    # Vectorized form of config.road_z. Exact knots from the contributor.
    north, south, mid, hn, hs = (np.interp(x, C._XS, row)
                                  for row in (C._Y_KN, C._Y_KS, C._Z_RC, C._Z_RN, C._Z_RS))
    t = np.clip((2*z+north+south)/(north-south), -1, 1)
    return mid-6.13+np.where(t < 0, (mid-hn)*t, (hs-mid)*t)


class Bed:
    def __init__(self, survey):
        self.start = survey['start']
        self.step = survey['step']
        self.lattice = np.asarray(survey['height'])*.0001
        mesh = [r[5:] for group in survey['patch'] for r in group['rows'] if r[1:5] == [121, 123, 119, 5]]
        self.asphalt = Tops(np.reshape(mesh, (-1, 3, 3)))

    def ground(self, x, z):
        ax, az = self.start
        x, z = np.broadcast_arrays(x, z)
        return map_coordinates(self.lattice, [(z.ravel()-az)/self.step, (x.ravel()-ax)/self.step],
                               order=1, mode='nearest').reshape(x.shape)

    def pavement(self, x, z):
        # Keep a clear walking surface at the kerbs. On the uphill south
        # shoulder the grass sometimes reaches beyond the old edge height.
        n = -np.interp(x, C._XS, C._Y_KN)
        s = -np.interp(x, C._XS, C._Y_KS)
        south = z > 481
        at = np.where(south, s, n)
        road = self.ground(x, at)
        edge = np.maximum(road, self.ground(x, np.where(south, s+2.14, n-2.1))-.086)
        # Meet the *fitted* walk at the east end of the span. Lower curbs
        # to that edge rather than projecting a step back onto the bridge.
        t = np.clip((x-559)/3, 0, 1)
        return edge*t+np.where(south, 3.182, 2.978)*(1-t)

    def adjust(self, x, z):
        return self.pavement(x, z)-cross_section(x, np.where(z > 481, 490, 471))

    def place(self, name, tri):
        if name.startswith(('ZE_Sidewalk', 'ZE_Kerb_', 'ZE_Bridge_North', 'TS_ZE_SF_Mark_')):
            tri = tri[tri[:, :, 0].max(axis=1) > 559.01]
            tri[:, :, 0] = tri[:, :, 0].clip(559)
        p = tri.reshape(-1, 3)
        x, y, z = p.T
        if name.startswith('TS_ZE_SF_Mark_'):
            if name == 'TS_ZE_SF_Mark_Yellow':
                # The slow-down lettering intersects a planter at 592.2 m.
                # Recenter between it and the lane dashes.
                center = tri.mean(axis=1)
                glyphs = (center[:, 0] > 587) & (center[:, 0] < 601) & (center[:, 2] > 482)
                tri[glyphs, :, 2] = 482.9 + (tri[glyphs, :, 2] - 483.34) * .94
            # A decal is bound to the rendered road, including local grade
            # corrections which can differ from the contact bed by 20 mm.
            y += self.asphalt.sample(x, z, self.ground(x, z))-cross_section(x, z)+.005
        elif name.startswith(('TS_ZE_SF_ArchFence_', 'TS_ZE_SF_Bollard_',
                              'TS_ZE_SF_SpeedBump_', 'TS_ZE_SF_Planter_')):
            y += self.ground(x, z)-cross_section(x, z)
        elif name.startswith('TS_ZE_SF_Gantry_'):
            y += self.adjust(C.GANTRY_X, -C.GANTRY_COLUMN_Y)
            # Leave enough depth separation for distant LED glyphs.
            if name.endswith('_LedGreen'):
                x += .018
            if name.endswith('_SignRed'):
                x += .006
        elif name in ('ZE_North_Terrace_Coping', 'ZE_North_Terrace_Plinth', 'ZE_North_Terrace_Grass'):
            # The surveyed east return projected into the existing pool
            # entrance (681.43, 467.82) and its stair corridor at z=468.21.
            # Shorten only that return, before deriving contacts or paint.
            # Keep its overhang and the road-facing edge under the brick pier.
            y += self.adjust(x, z)
            edge = (x >= 681.4) & (x < 686.1) & (z < 472.01)
            z[edge] = np.interp(z[edge], [466.50, 467.82, 468.86, 472.01],
                                [469.12, 469.52, 469.84, 472.01])
        elif name.startswith('ZE_Sign_Zhiyuan_'):
            # Campus facade projects as far as z=465.08 at the contact.
            # Keep both mounts embedded and lift the lettering clear.
            z += .15
        elif name.startswith('ZE_South_Stairs_'):
            y += self.adjust(595.5, 490.)
        else:
            y += self.adjust(x, z)
            if name.startswith(('ZE_Sidewalk_', 'ZE_Kerb_', 'ZE_Bridge_North_Kerb')):
                bottom = y < self.pavement(x, z)-.04
                y[bottom] = np.minimum(y[bottom], self.ground(x[bottom], z[bottom])-.08)
        return tri


def place(survey, work):
    bed = Bed(survey)
    batches = {}
    for key in work:
        if key == 'plants':
            continue
        name, colour = key.split('@')
        tri = bed.place(name, work[key])
        assert np.isfinite(tri).all(), name
        batches[name] = (tri, colour)
    seat_pits(bed, batches, work["plants"])
    return bed, batches


def seat_pits(bed, batches, plants):
    # The Blender file contains 29 empty tree boxes on one cadence and 42
    # trunks on another. Keep the author's mould, instance at the actual
    # street tree roots and resolve each crown against the signed pavement.
    rows = [r[1:].astype(float) for r in plants if 'StreetTree' in r[0]]
    for name in ('ZE_TreePit_Kerbs', 'ZE_TreePit_Soil'):
        t, colour = batches[name]
        source = t[abs(t[:, :, 0].mean(1)-564.) < .7].copy()
        if len(source) not in (24, 48) or source[:, :, 2].min() < 487:
            raise ValueError('Recheck the south tree pit template')
        x, y, z = source.reshape(-1, 3).T
        dh = y-bed.pavement(x, z)
        new = []
        for tx, _, tz, _, _ in rows:
            a = source.copy()
            u, v, w = a.reshape(-1, 3).T
            u[:] = x-564.+tx
            w[:] = (z-487.97)*.82+tz
            v[:] = bed.pavement(u, w)+dh
            new.append(a)
        batches[name] = np.concatenate(new), colour
