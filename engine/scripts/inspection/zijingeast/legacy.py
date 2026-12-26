# SPDX-License-Identifier: MIT
"""Retire the old street lamps and axial dash pattern. Never touch old bridge faces."""
from collections import Counter
import gzip

import numpy as np

from rebase import load, unpack

INKS = {(86, 94, 95, 0): 'poles', (169, 175, 173, 0): 'arms',
        (243, 241, 232, 30): 'heads', (134, 137, 130, 0): 'bases'}


def runs(marked):
    boundaries, = np.where(np.diff(np.r_[False, marked, False]))
    return [[int(i), int(j-i)] for i, j in boundaries.reshape(-1, 2)]


def cuts(atlas, patch):
    seen = Counter()
    render, physical, poles = [], [], []
    for block in patch:
        faces = block['faces']
        marked = np.zeros(faces, dtype=bool)
        for i, r, g, b, a, *vs in block['rows']:
            ink = r, g, b, a
            x, y, z = np.array(vs).reshape(3, 3).T
            kind = INKS.get(ink)
            if kind and z.min() > 472 and z.max() < 490:
                # The bridge owns the shaft, arm and head at x=558.807.
                # Its separate, low concrete foot still belongs to the WSP.
                if x.min() < 559 and not (kind == 'bases' and max(abs(x-558.807)) < .13):
                    continue
                if kind == 'poles':
                    poles.append(np.column_stack([x, z]))
            elif (ink == (226, 223, 169, 0) and 559 < x.min() < 783
                  and 476 < z.mean() < 485):
                kind = 'paint'
            else:
                continue
            marked[i] = True
            seen[kind] += 1
        if marked.any():
            render.append({k: v for k, v in block.items() if k != 'rows'} |
                          dict(drop=runs(marked), lower=[]))
    if seen['poles'] != 192 or seen['heads'] != 192 or seen['arms'] != 192 or seen['bases'] != 132:
        raise ValueError('Resurvey the pole geometry: '+str(seen))
    # Fit pole contact pages to measured render footprints. These are
    # unmodified source indices, before any earlier site's cuts are applied.
    shafts = np.asarray(poles).reshape(-1, 2)
    head, body = unpack(gzip.decompress(load(atlas['contact'])))
    at = len(body)-sum(r[3]*18 for r in head['pages'])
    for tx, tz, kind, n, x, z, end, far in head['pages']:
        start = at
        at += n*18
        if kind != 'wall-urban_near' or end < 559 or x > 784 or far < 472 or z > 490:
            continue
        raw = np.frombuffer(body, 'u1', 18*n, start).reshape(18, n).T.copy()
        p = raw.view('<i2').reshape(n, 3, 3)*.01+[tx*32, 0, tz*32]
        mask = np.ptp(p[:, :, 1], axis=1) > 5.96
        mask &= np.ptp(p[:, :, 1], axis=1) < 6.
        for j in np.flatnonzero(mask):
            mask[j] = (abs(p[j, :, [0, 2]].T[:, None, :]-shafts) < .006).all(2).any(1).all()
        if mask.any():
            seen['physics'] += int(mask.sum())
            physical.append(dict(id=f'surface.{kind}.{tx}.{tz}', faces=n, drop=runs(mask)))
    print('Legacy:', dict(seen))
    if seen['physics'] != 128 or seen['paint'] != 206:
        raise ValueError('Resurvey the old lamp contacts')
    return dict(site='taishan.eastapproach', asset='eastapproach', grid=[], fallback=False,
                physical=physical, render=render)
