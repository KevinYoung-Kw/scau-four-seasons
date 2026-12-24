# SPDX-License-Identifier: MIT
"""Identify the original span by its geometry, never by old chunk numbers."""
from collections import Counter
import gzip

import numpy as np
from scipy.spatial import cKDTree

from mesh import original
from rebase import load, unpack
from stage import geometry

COLOURS = {
    'rail': (164, 176, 175, 0), 'concrete': (181, 173, 153, 0),
    'post': (131, 145, 145, 0), 'stripe': (225, 222, 194, 0),
    'surface': (121, 123, 119, 5),
}


def runs(keep):
    edges, = np.where(np.diff(np.r_[False, keep, False]))
    return [[int(a), int(b-a)] for a, b in edges.reshape(-1, 2)]


def sources():
    triangles, inks, parts = [], [], []
    for name, material, points, faces in original():
        xyz = np.array(points)[:, [0, 2, 1]]*[1, 1, -1]-[0, 6.13, 0]
        triangles.extend(xyz[faces])
        inks.extend([COLOURS[material]]*len(faces))
        parts.extend([name.split('/')[-1]]*len(faces))
    return np.array(triangles), np.array(inks), np.array(parts)


def pieces(atlas):
    head, data = unpack(geometry(atlas))
    at = 0
    for page in head['pages']:
        start = at
        at += page[10]
        if page[4] > 560 or page[7] < 306 or page[6] > 492 or page[9] < 472 or page[5] > 14:
            continue
        blocks, body = unpack(gzip.decompress(data[start:at]))
        offset = fragment = 0
        for chunk, (n, x, y, z, step, mat) in enumerate(blocks):
            if mat == 0:
                ink = np.frombuffer(body, 'u1', 4*n, offset+18*n).reshape(4, n).T
                q = np.frombuffer(body, 'u1', 18*n, offset).reshape(18, n).T.copy().view('<i2').reshape(n, 3, 3)
                q[:, 1:] += q[:, :1]
                yield page[11], chunk, fragment, q*step+[x, y, z], ink
            offset += n*(22 if mat < 2 else 27)
            fragment += n


def contacts(atlas):
    head, body = unpack(gzip.decompress(load(atlas['contact'])))
    at = len(body)-sum(r[3]*18 for r in head['pages'])
    for tx, tz, kind, n, x, z, end, far in head['pages']:
        start = at
        at += n*18
        if end < 306 or x > 560 or far < 472 or z > 492 or kind not in ('deck', 'wall-ground', 'wall-urban_near'):
            continue
        raw = np.frombuffer(body, 'u1', 18*n, start).reshape(18, n).T.copy()
        yield f'surface.{kind}.{tx}.{tz}', kind, raw.view('<i2').reshape(n, 3, 3)*.01+[tx*32, 0, tz*32]


def matched(p, source, tree, tolerance, flat=False):
    # Winding and the first vertex may differ. Match a permutation of the
    # three vertices, not just the extents of a face or its centroid.
    _, ids = tree.query(p.mean(1)[:, [0, 2]] if flat else p.mean(1))
    a, b = p[:, :, None], source[ids, None]
    close = (np.abs(a-b) <= tolerance).all(3)
    fits = close.any(1).all(1) & close.any(2).all(1)
    return ids, fits


def cut(atlas):
    reference, colours, parts = sources()
    tree = cKDTree(reference.mean(1))
    # Grade correction in WSP moved the old asphalt vertically by up to
    # 107 mm. Its plan, material and all three XZ vertices must still match.
    road = np.flatnonzero(parts == 'surface')
    footprint = cKDTree(reference[road].mean(1)[:, [0, 2]])
    seen = np.zeros(len(reference), dtype=int)
    render, physical = [], []
    old_lamp = 0
    for page, chunk, fragment, p, ink in pieces(atlas):
        i, ok = matched(p, reference, tree, .0011)
        mask = (ink == COLOURS['surface']).all(1)
        if mask.any():
            j, ok[mask] = matched(p[mask], reference[road], footprint, [.0011, .108, .0011], True)
            i[mask] = road[j]
        ok &= (ink == colours[i]).all(1)
        # A former approach light stands through the east walk and its
        # sign. The new arched lamp immediately behind it replaces it.
        pole = ((abs(p[:, :, 0]-558.807) < .16) & (p[:, :, 2] > 473.78) &
                (p[:, :, 2] < 474.93) & (p[:, :, 1] >= 3.105) & (p[:, :, 1] < 9.17)).all(1)
        pole &= np.isin(ink[:, 0], [86, 169, 243])
        old_lamp += int(pole.sum())
        np.add.at(seen, i[ok], 1)
        ok |= pole
        if ok.any():
            render.append(dict(page=page, chunk=chunk, fragment=fragment,
                               faces=len(p), drop=runs(ok), lower=[]))
    if old_lamp != 36:
        raise ValueError('Recheck the superseded east light')
    if len(reference) != 22420 or not np.all(seen == 1):
        raise ValueError('Re-survey the old bridge. Missing or duplicate render faces')
    removed = Counter()
    for key, kind, p in contacts(atlas):
        if kind == 'deck':
            # The contact bake samples both old lanes once per metre.
            x, y, z = p.transpose(2, 0, 1)
            ok = ((x >= 306.999) & (x <= 559.001) & (z > 474.8) & (z < 490.8) &
                  (y > 2.85) & (y < 9.6)).all(1)
            removed['deck'] += int(ok.sum())
        elif kind == 'wall-urban_near':
            ok = ((abs(p[:, :, 0]-558.805) < .07) & (abs(p[:, :, 2]-473.87) < .07) &
                  (p[:, :, 1] >= 3.10) & (p[:, :, 1] <= 9.10)).all(1)
            removed['lamp'] += int(ok.sum())
        else:
            i, ok = matched(p, reference, tree, .0056)
            ok &= np.isin(parts[i], ['post', 'rail'])
            removed.update(parts[i[ok]])
        if ok.any():
            physical.append(dict(id=key, faces=len(p), drop=runs(ok)))
    if removed != dict(deck=1488, rail=4632, post=2328, lamp=8):
        raise ValueError(f'Contact survey mismatch: {removed}')
    return dict(site='zijing.span', asset='zijingspan', grid=[], physical=physical, render=render)
