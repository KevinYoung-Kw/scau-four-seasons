# SPDX-License-Identifier: MIT
"""Rebatch FeiYi-od's bridge without removing any faces or changing positions."""
from collections import defaultdict
import gzip
from itertools import chain
from layby import graphics
import json
import struct

import numpy as np

from rebase import compact

ORIGIN = np.array([433., 6.13, 482.])
# Linear vertex colours retain each original finish. These run-time roughness
# groups avoid a separate draw for every coloured screw, leaf and letter.
FINISH = {
    'mineral': (.84, 0), 'enamel': (.48, .1), 'steel': (.49, .62),
    'paint': (.72, 0), 'foliage': (.89, 0), 'light': (.31, .1)
}


def read(path):
    blob = path.read_bytes()
    magic, version, size, n, tag = struct.unpack_from('<4sIII4s', blob)
    if (magic, version, size, tag) != (b'glTF', 2, len(blob), b'JSON'):
        raise ValueError('Expected standalone bridge GLB')
    doc = json.loads(blob[20:20+n])
    data = memoryview(blob)[28+n:]

    def field(i):
        a = doc['accessors'][i]
        v = doc['bufferViews'][a['bufferView']]
        kind = {5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']]
        dim = {'SCALAR': 1, 'VEC3': 3}[a['type']]
        if 'byteStride' in v or v['buffer'] != 0:
            raise ValueError('Unexpected interleaved input')
        offset = v.get('byteOffset', 0)+a.get('byteOffset', 0)
        return np.frombuffer(data, kind, a['count']*dim, offset).reshape(-1, 3)

    for node in doc['nodes']:
        if set(node) != {'name', 'mesh'}:
            raise ValueError('Apply all transforms first')
        [prim] = doc['meshes'][node['mesh']]['primitives']
        mat = doc['materials'][prim['material']]['pbrMetallicRoughness']
        attrs = prim['attributes']
        yield (node['name'], mat, field(attrs['POSITION']), field(attrs['NORMAL']),
               field(prim['indices']))


def finish(name, mat):
    if name == 'Lamp.Lens':
        return 'light'
    if name.startswith(('Paint.', 'Sign.', 'Hump.')):
        return 'paint'
    if name.startswith(('Vine.', 'Bed.Sage', 'Bed.Moss', 'Planter.')):
        return 'foliage'
    if mat.get('metallicFactor', 1) > .3:
        return 'steel'
    return 'enamel' if mat.get('roughnessFactor', 1) < .65 else 'mineral'


def bundle(path):
    groups = defaultdict(list)
    inputs = set()
    for name, mat, pos, norm, faces in chain(read(path), graphics()):
        if not name.startswith('Layby.'):
            inputs.add(name)
        colour = np.rint(np.array(mat['baseColorFactor'])*65535).astype('<u2')
        xyz = (pos-ORIGIN).astype('<f4')
        # Keep foliage and paving spatially local for frustum culling.
        kind = finish(name, mat)
        cells = np.clip(np.floor((pos[faces, 0].mean(1)-259)/75), 0, 3).astype(int)
        for cell in np.unique(cells):
            ids, index = np.unique(faces[cells == cell].ravel(), return_inverse=True)
            n = np.zeros((len(ids), 4), 'i1')
            n[:, :3] = np.rint(norm[ids]*127).clip(-127, 127)
            c = np.broadcast_to(colour, (len(ids), 4))
            groups[int(cell), kind].append((name, xyz[ids], n, c, index))

    if not {'Deck.Asphalt', 'Walk.Clay', 'Hump.Yellow', 'Trellis.Jade',
            'Vine.Green', 'Sign.Blue', 'Planter.Frame'}.issubset(inputs):
        raise ValueError('Incomplete bridge-detail export')
    blob = bytearray()
    doc = dict(asset={'version': '2.0', 'generator': 'Wushan / zijing_detail'},
               buffers=[], nodes=[], meshes=[], materials=[], accessors=[], bufferViews=[],
               scenes=[dict(nodes=[])], scene=0)
    for kind, (roughness, metallic) in FINISH.items():
        material = dict(name=kind, doubleSided=True, pbrMetallicRoughness=dict(
            metallicFactor=metallic, roughnessFactor=roughness))
        if kind == 'light':
            material['emissiveFactor'] = [.55, .47, .32]
        doc['materials'].append(material)

    def accessor(a, code, shape, **kwargs):
        desc = dict(buffer=0, byteOffset=len(blob), byteLength=a.nbytes)
        if code == 5120:
            desc['byteStride'] = 4
        i = len(doc['bufferViews'])
        doc['bufferViews'].append(desc)
        doc['accessors'].append(dict(bufferView=i, componentType=code, count=len(a),
                                     type=shape, **kwargs))
        blob.extend(a.tobytes())
        blob.extend(bytes(-len(blob) % 4))
        return i

    total = 0
    for (cell, kind), group in sorted(groups.items()):
        spans, indices = [], []
        start = offset = 0
        for source, pos, _, _, index in group:
            spans.append([start, len(index)//3, source])
            indices.append(index+offset)
            start += len(index)//3
            offset += len(pos)
        total += start
        p, n, c = (np.concatenate(v) for v in list(zip(*group))[1:4])
        a = dict(POSITION=accessor(p, 5126, 'VEC3', min=p.min(0).tolist(), max=p.max(0).tolist()),
                 NORMAL=accessor(n, 5120, 'VEC3', normalized=True),
                 COLOR_0=accessor(c, 5123, 'VEC4', normalized=True))
        narrow = offset < 65536
        ix = accessor(np.concatenate(indices).astype('<u2' if narrow else '<u4'),
                      5123 if narrow else 5125, 'SCALAR')
        prim = dict(attributes=a, indices=ix, material=list(FINISH).index(kind))
        i = len(doc['nodes'])
        doc['meshes'].append(dict(primitives=[prim]))
        doc['nodes'].append(dict(name=f'zijing_{cell}_{kind}', mesh=i, extras=dict(sourceSpans=spans)))
        doc['scenes'][0]['nodes'].append(i)
    doc['buffers'].append(dict(byteLength=len(blob)))
    header = compact(doc)
    header += b' '*(-len(header) % 4)
    out = struct.pack('<4sIII4s', b'glTF', 2, 28+len(header)+len(blob), len(header), b'JSON')
    out += header+struct.pack('<I4s', len(blob), b'BIN\0')+blob
    print(f'{total:,} triangles, {len(inputs)} source meshes, {len(groups)} draws')
    return gzip.compress(out, compresslevel=8, mtime=0)
