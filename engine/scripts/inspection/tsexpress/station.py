# SPDX-License-Identifier: MIT
"""Place an exported single-station GLB. No dependency on the Blender files at runtime."""
from collections import defaultdict
from copy import deepcopy
import gzip
import json
import struct

import numpy as np
from scipy.spatial.transform import Rotation

from rebase import compact, digest

# Retain the source metre and give the two units their own real-world grade.
HALL = (1136.2, -2.65, 643.30)
TENT = (1091.5, -4.95, 643.5)
ORIGIN = np.array([1102., 0., 645.])


def street(origin, u, v, up):
    x, y, z = origin
    return x-u, y+up, z+v


def world(xyz, canopy, vector=False):
    # Source glTF axes: +X right in the panorama, -Z into the hall, Y up.
    x, y, z = xyz.T
    if canopy:
        # Undo the provisional right turn (31, 6, -pi/2) in annex.py.
        u, v = (z, x) if vector else (6+z, x-31)
    else:
        u, v = x, -z
    origin = (0., 0., 0.) if vector else TENT if canopy else HALL
    return np.stack(street(origin, u, v, y), axis=1)


class Archive:
    def __init__(self, file):
        src = file.read_bytes()
        magic, version, size, n, tag = struct.unpack_from('<4sIII4s', src)
        if (magic, version, size, tag) != (b'glTF', 2, len(src), b'JSON'):
            raise ValueError('Supply station.glb from the Blender export')
        self.sha = digest(src)
        self.doc = json.loads(src[20:20+n])
        self.data = memoryview(src)[28+n:]
        if len(self.doc['images']) != 2 or any('uri' in v for v in self.doc['buffers']+self.doc['images']):
            raise ValueError('Expected two embedded textile maps, without environment proxies')

    def view(self, i):
        v = self.doc['bufferViews'][i]
        if 'byteStride' in v or v['buffer'] != 0:
            raise ValueError('Apply transforms and export plain accessors')
        start = v.get('byteOffset', 0)
        return self.data[start:start+v['byteLength']]

    def field(self, i):
        a = self.doc['accessors'][i]
        dtype = {5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']]
        dim = {'SCALAR': 1, 'VEC3': 3, 'VEC2': 2}[a['type']]
        return np.frombuffer(self.view(a['bufferView']), dtype, a['count']*dim,
                             a.get('byteOffset', 0)).reshape(-1, dim)

    def meshes(self):
        d = self.doc
        nodes = d['nodes']
        root, = d['scenes'][d['scene']]['nodes']
        groups = {nodes[i]['name'][:2]: nodes[i] for i in nodes[root]['children']}
        if set(groups) != {'01', '02', '03', '04', '05'}:
            raise ValueError('Need the five author groups in station.glb')
        for k in ('01', '02', '03', '04'):
            group = groups[k]
            if set(group) != {'name', 'children'}:
                raise ValueError('Unexpected transform on '+group['name'])
            for i in group['children']:
                node = nodes[i]
                label = node['name']
                if set(node)-{'name', 'mesh', 'rotation', 'translation', 'scale'}:
                    raise ValueError('Unexpected node '+label)
                mat = Rotation.from_quat(node.get('rotation', [0., 0., 0., 1.])).as_matrix()
                mat *= node.get('scale', [1., 1., 1.])
                inv = np.linalg.inv(mat)
                for prim in d['meshes'][node['mesh']]['primitives']:
                    attr = prim['attributes']
                    pos = self.field(attr['POSITION'])@mat.T+node.get('translation', [0., 0., 0.])
                    norm = self.field(attr['NORMAL'])@inv
                    norm /= np.maximum(np.linalg.norm(norm, axis=1)[:, None], 1.e-7)
                    pos = world(pos, k == '04')
                    normal = world(norm, k == '04', True)
                    # A zero direction in a radial bed once yielded a 7.665e15 m vertex.
                    if not np.all((pos >= [1069., -5.2, 641.8]) & (pos <= [1137., 1., 650.])):
                        raise ValueError('Check the station datum or source bounds on '+label)
                    m = d['materials'][prim['material']]
                    tc = self.field(attr['TEXCOORD_0']) if 'normalTexture' in m else None
                    yield k, label, m, pos, normal, tc, self.field(prim['indices']).ravel()


def textile(item):
    # Some 5.2 exports write -1 for the active UV channel. Only TEXCOORD_0
    # exists on the cloth. Resolve it explicitly, including clearcoat.
    if isinstance(item, dict):
        return {k: (0 if k == 'texCoord' else textile(v)) for k, v in item.items()}
    return item


def finish(material):
    if 'normalTexture' in material or 'emissiveFactor' in material:
        return material['name'], textile(deepcopy(material)), [1.]*4
    pbr = material['pbrMetallicRoughness']
    rgb = pbr.get('baseColorFactor', [1.]*4)
    if pbr.get('metallicFactor', 1.) > .4:
        kind, r, m = 'zinc', .46, .56
    elif pbr.get('roughnessFactor', 1.) < .52:
        kind, r, m = 'enamel', .44, .17
    elif pbr.get('roughnessFactor', 1.) < .76:
        kind, r, m = 'paint', .61, .06
    else:
        kind, r, m = 'matte', .89, 0.
    return kind, dict(name=kind, doubleSided=True, pbrMetallicRoughness=dict(
        metallicFactor=m, roughnessFactor=r)), rgb


def role(label):
    for kind, words in (
        ('floor', ('地坪', '草坪', '路面', '地面', '排水', '拼缝人造草', '门前/soil', '门前/drain', '门前/limestone')),
        ('entry', ('门楣', '标牌', '招牌', '字牌')),
        ('roof', ('棚顶', '屋面', '天棚', '天花', '挑檐', '屋架', '顶棚', '檐口', '遮阳布')),
        ('stair', ('门前/step', '门前/edge', '门前/nose')),
        ('wall', ('墙', '挡板', '篷布', '帘')),
        ('column', ('柱', '支架')),
        ('furniture', ('柜', '架', '快件', '台', '设备', '屏', '梯')),
    ):
        if any(key in label for key in words):
            return kind
    return 'other'


def pack(src, additions, ledger):
    doc = dict(asset={'version': '2.0', 'generator': 'Wushan / Taishan Express'},
               buffers=[], nodes=[], meshes=[], materials=[], accessors=[], bufferViews=[],
               scenes=[dict(nodes=[])], scene=0)
    blob = bytearray()

    def view(data, **extra):
        idx = len(doc['bufferViews'])
        doc['bufferViews'].append(dict(buffer=0, byteOffset=len(blob), byteLength=len(data), **extra))
        blob.extend(data)
        blob.extend(bytes(-len(blob) % 4))
        return idx

    def field(data, code, dim, **extra):
        idx = len(doc['accessors'])
        slot = view(data.tobytes(), **({'byteStride': 4} if code == 5120 else {}))
        doc['accessors'].append(dict(bufferView=slot, componentType=code,
                                     count=len(data), type=dim, **extra))
        return idx

    for k in ('textures', 'samplers', 'extensionsUsed'):
        if k in src.doc:
            doc[k] = src.doc[k]
    doc['extensionsUsed'].append('KHR_mesh_quantization')
    doc['extensionsRequired'] = ['KHR_mesh_quantization']
    doc['images'] = [dict(img, bufferView=view(src.view(img['bufferView']))) for img in src.doc['images']]
    groups = defaultdict(list)
    palette = {}
    tally = defaultdict(int)
    for section, name, m, p, n, uv, ids in src.meshes():
        kind, paint, rgba = finish(m)
        palette[kind] = paint
        groups['tent' if section == '04' else 'hall', kind].append((name, p, n, uv, rgba, ids))
        tally[section] += len(ids)//3
    if min(tally.values()) < 1000 or len(tally) != 4:
        raise ValueError('Incomplete author export')
    # Add the same landing surfaces used by the contact compiler.
    for label, vertices, colour in additions:
        tri = np.asarray(vertices, dtype=np.float64)
        n = np.cross(tri[:, 1]-tri[:, 0], tri[:, 2]-tri[:, 0])
        norm = np.linalg.norm(n, axis=1)
        good = norm > 1.e-8
        p = tri[good].reshape(-1, 3)
        nn = np.repeat(n[good]/norm[good, None], 3, axis=0)
        groups['yard', 'matte'].append((label, p, nn, None, colour, np.arange(len(p))))
    doc['materials'] = list(palette.values())
    records = {}
    for (section, kind), items in sorted(groups.items()):
        node = 'express_'+section+'_'+kind
        material = list(palette).index(kind)
        idx, spans, start, offset = [], [], 0, 0
        for name, p, _, _, _, indices in items:
            # A Blender object can span several material batches.
            key = 'taishan-express.'+digest(compact([section, name]))[:20]
            if key not in records:
                records[key] = dict(id=key, name=name, mesh=name, collection=section, role=role(name),
                                    source='frontage.py' if section=='yard' else 'station.glb',
                                    sha256=ledger['yard'] if section=='yard' else src.sha,
                                    materials=[], triangles=0, draw=[],
                                    bounds=[p.min(0).tolist(), p.max(0).tolist()])
            obj = records[key]
            assert obj['name'] == name and obj['collection'] == section
            box = obj['bounds']
            box[0] = np.minimum(box[0], p.min(0)).tolist()
            box[1] = np.maximum(box[1], p.max(0)).tolist()
            if material not in obj['materials']:
                obj['materials'].append(material)
            obj['triangles'] += len(indices)//3
            obj['draw'].append(dict(node=node, firstFace=start, faces=len(indices)//3))
            spans.append([start, len(indices)//3, key])
            idx.append(indices.astype('<u4')+offset)
            offset += len(p)
            start += len(indices)//3
        pos = (np.concatenate([item[1] for item in items])-ORIGIN).astype('<f4')
        normals = np.zeros((len(pos), 4), 'i1')
        normals[:, :3] = np.rint(np.concatenate([item[2] for item in items])*127).clip(-127, 127)
        attrs = dict(POSITION=field(pos, 5126, 'VEC3', min=pos.min(0).tolist(), max=pos.max(0).tolist()),
                     NORMAL=field(normals, 5120, 'VEC3', normalized=True))
        if items[0][3] is not None:
            attrs['TEXCOORD_0'] = field(np.concatenate([item[3] for item in items]), 5126, 'VEC2')
        if any(item[4] != [1.]*4 for item in items):
            colours = np.concatenate([np.broadcast_to(rgba, (len(p), 4)) for _, p, _, _, rgba, _ in items])
            attrs['COLOR_0'] = field(np.rint(colours*65535).astype('<u2'), 5123, 'VEC4', normalized=True)
        short = offset <= 65535
        ix = field(np.concatenate(idx).astype('<u2' if short else '<u4'), 5123 if short else 5125, 'SCALAR')
        prim = dict(attributes=attrs, material=list(palette).index(kind), indices=ix)
        i = len(doc['nodes'])
        doc['meshes'].append(dict(primitives=[prim]))
        doc['nodes'].append(dict(name='express_'+section+'_'+kind, mesh=i, extras=dict(sourceSpans=spans)))
        doc['scenes'][0]['nodes'].append(i)
    ledger['materials'] = list(palette)
    ledger['objects'] = list(records.values())
    doc['buffers'].append(dict(byteLength=len(blob)))
    header = compact(doc)
    header += b' '*(-len(header) % 4)
    out = struct.pack('<4sIII4s', b'glTF', 2, 28+len(header)+len(blob), len(header), b'JSON')
    out += header+struct.pack('<I4s', len(blob), b'BIN\0')+blob
    print(f'{dict(tally)} triangles, {len(groups)} draws')
    return gzip.compress(out, compresslevel=8, mtime=0)
