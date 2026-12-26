# SPDX-License-Identifier: MIT
"""Material batches with reversible face ranges and no vertex displacement."""
from collections import defaultdict
import gzip
import struct

import numpy as np

from finish import finish, material, texcoords
from gzip_stamp import pinned
from paving import rebuild
from rebase import compact, digest

ORIGIN = [618, 0, 265]
SITE = 'taishan-northfield'


def role(obj):
    name = obj['name']
    if obj['part'] != 'equipment':
        return obj['part']
    for token, tag in [('围墙', 'wall'), ('网门', 'gate'), ('围网', 'fence'), ('管理牌', 'sign'),
                       ('排水', 'drain'), ('大屏', 'scoreboard'), ('铺地', 'paving'), ('土面', 'soil'),
                       ('草地', 'soil'), ('灯杆', 'lamp'), ('垃圾桶', 'bin'), ('配电箱', 'utility')]:
        if token in name:
            return tag
    return 'equipment'


class Batches:
    """Pack the source order into draws. Never deduplicate across a colour or normal seam."""

    def __init__(self):
        self.buffer = bytearray()
        self.doc = dict(
            asset=dict(version='2.0', generator='Wushan / TS-013',
                       copyright='Fnw-quqi #59 / Wushan · © OpenStreetMap contributors, ODbL 1.0'),
            scene=0, scenes=[dict(nodes=[])], nodes=[], meshes=[], materials=[], bufferViews=[], accessors=[],
            extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'],
            textures=[], images=[], samplers=[dict(magFilter=9729, minFilter=9987, wrapS=10497, wrapT=10497)])

    def view(self, data, **extra):
        views = self.doc['bufferViews']
        views.append(dict(buffer=0, byteOffset=len(self.buffer), byteLength=len(data), **extra))
        self.buffer.extend(data)
        self.buffer.extend(bytes(-len(self.buffer) % 4))
        return len(views)-1

    def attribute(self, data, component, kind, **extra):
        layout = dict(byteStride=4) if component == 5120 else {}
        view = self.view(data.tobytes(), **layout)
        fields = self.doc['accessors']
        fields.append(dict(bufferView=view, type=kind, componentType=component, count=len(data), **extra))
        return len(fields)-1

    def add(self, kind, groups):
        node = 'northfield_'+kind
        spans = []
        start = 0
        data = []
        for rec, pts, face_normal, tint, uv in groups:
            rec['triangles'] += len(pts)
            rec['draw'].append(dict(node=node, firstFace=start, faces=len(pts)))
            spans.append([start, len(pts), rec['id']])
            start += len(pts)
            arr = [pts.reshape(-1, 3)-ORIGIN,
                   np.repeat(np.rint(face_normal*127), 3, axis=0),
                   np.broadcast_to(np.rint(np.asarray(tint)*65535), (len(pts)*3, 4))]
            if uv is not None:
                arr.append(uv.reshape(-1, 2))
            data.append(np.column_stack(arr).astype('<f4'))
        rows = np.concatenate(data)
        if not np.isfinite(rows).all():
            raise ValueError('Non-finite triangle data in '+kind)
        keys = rows.view('V'+str(rows.strides[0])).ravel()
        _, first, index = np.unique(keys, return_index=True, return_inverse=True)
        v = rows[first]
        pos = v[:, :3]
        normal = np.zeros((len(pos), 4), 'i1')
        normal[:, :3] = v[:, 3:6].astype('i1')
        attributes = dict(
            POSITION=self.attribute(pos, 5126, 'VEC3', min=pos.min(0).tolist(), max=pos.max(0).tolist()),
            NORMAL=self.attribute(normal, 5120, 'VEC3', normalized=True),
            COLOR_0=self.attribute(v[:, 6:10].astype('<u2'), 5123, 'VEC4', normalized=True))
        if v.shape[1] == 12:
            attributes['TEXCOORD_0'] = self.attribute(v[:, 10:12], 5126, 'VEC2')
        short = len(v) <= 65535
        ix = self.attribute(index.astype('<u2' if short else '<u4'), 5123 if short else 5125, 'SCALAR')
        slot = len(self.doc['meshes'])
        self.doc['materials'].append(material(kind, self))
        self.doc['meshes'].append(dict(primitives=[dict(attributes=attributes, indices=ix, material=slot)]))
        meta = dict(sourceSpans=spans)
        if kind == 'track':
            meta['keepSurface'] = True
        self.doc['nodes'].append(dict(mesh=slot, name=node, extras=meta))
        self.doc['scenes'][0]['nodes'].append(slot)

    def encode(self):
        self.doc['buffers'] = [dict(byteLength=len(self.buffer))]
        header = compact(self.doc)
        header += b' '*(-len(header) % 4)
        raw = struct.pack('<4sIII4s', b'glTF', 2, 28+len(header)+len(self.buffer), len(header), b'JSON')
        raw += header+struct.pack('<I4s', len(self.buffer), b'BIN\0')+self.buffer
        return pinned(gzip.compress(raw, compresslevel=8, mtime=0))


def bake(export):
    pavement = rebuild(export)
    palette, objects = [], []
    groups = defaultdict(list)
    for obj in export['objects']:
        p = np.asarray(obj['vertices'])
        source = 'src/districts/taishan/northfield/build.py' if obj['part'] == 'equipment' else 'src/campus/fields.py'
        record = dict(id=SITE+'.'+digest(compact([source, obj['name']]))[:20],
                      name=obj['name'], mesh=obj['mesh'], role=role(obj), source=source,
                      sha256=export['sources'][source], materials=[], draw=[], triangles=0)
        objects.append(record)
        bounds = []
        for part in obj['groups']:
            if not part['faces']:
                continue
            if part['name'] not in palette:
                palette.append(part['name'])
            record['materials'].append(palette.index(part['name']))
            q = pavement.get((obj['name'], part['name']))
            if q is None:
                q = p[part['faces']]
            bounds.extend((q.min((0, 1)), q.max((0, 1))))
            n = np.cross(q[:, 1]-q[:, 0], q[:, 2]-q[:, 0])
            areas = np.linalg.norm(n, axis=1)
            if areas.min() < 1e-10:
                raise ValueError('Degenerate triangle in '+obj['name'])
            n /= areas[:, None]
            kind = 'track' if obj['part'] == 'court' else finish(part['name'])
            tint = part['colour'][:3]+[1.]
            if kind in ('track', 'brick', 'soil'):
                tint[:3] = np.minimum(np.asarray(tint[:3])*1.165, 1.).tolist()
            uv = texcoords(kind, q, n, part.get('uv'))
            groups[kind].append((record, q, n, tint, uv))
        record['bounds'] = [np.min(bounds, axis=0).tolist(), np.max(bounds, axis=0).tolist()]
    if len({r['id'] for r in objects}) != len(objects):
        raise ValueError('Duplicate source identity')
    view = Batches()
    for kind in sorted(groups):
        view.add(kind, groups[kind])
    print(len(objects), 'objects,', sum(r['triangles'] for r in objects), 'triangles,', len(groups), 'draws')
    ledger = dict(schema=1, id=SITE, objects=objects, materials=palette, sources=export['sources'])
    return view.encode(), ledger
