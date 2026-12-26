# SPDX-License-Identifier: MIT
"""Batch the photographed street furniture, keeping Blender IDs for every face."""
import gzip
import io
import json
import struct
from collections import defaultdict
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

from fit import normal
from rebase import compact, digest

SITE = 'taishan-eastapproach'
ASSET = 'eastapproach'
ORIGIN = [670, 0, 481]
SOURCE = Path(__file__).resolve().parents[4]/'src/districts/taishan/zijing_east'
# Linearize authored paint colours, not the grey Blender viewport fallback.
PIGMENT = dict(
    ConcreteKerb='86827a', StoneCoping='ada89f', ConcreteStairs='9d9a93',
    SoilBed='3a2e23', CastIronGrate='414447', GrassTerrace='526137',
    RedPaverSidewalk='825b53', PinkPaverApron='b98d8c', TactilePaving='c4b38c',
    RubbleStoneWall='736e65', RedBrickWall='974c3e', FenceDarkGreen='2e4538',
    FenceWhiteArch='d8d7d1', StainlessSteel='c9cfd4', GantryWhiteSteel='cfd4d7',
    LampHousingSilver='adb3b9', LampLens='f7efd6', LedGreenGlow='3ae376',
    ControlBoxGrey='bcc2c6', ReflectiveYellowGreen='c9e02c', RubberBaseBlack='2b2d30',
    HydrantRed='a1221f', PostboxGreen='1e5b3c', PaintYellowRoad='cd951c',
    PaintWhiteRoad='d4d2ca', SpeedBumpGrey='3e4044', SignBlue='154d8d',
    SignYellow='d4bd34', SignWhite='e0e2df', SignRed='b62421', SignGreen='1d5c3f',
    SignBackGrey='92979c', LedBezelBlack='202326', GoldSignZhiyuan='c9a55e',
    FoliageBroadleafA='627843', FoliageHedge='4e7239', WoodPlanterRed='764333',
    ReflectiveRedWhite='ffffff', BarkNatural='483425')
TILES = {'RedPaverSidewalk': 'paving', 'PinkPaverApron': 'paving', 'TactilePaving': 'guide',
         'RubbleStoneWall': 'rubble', 'RedBrickWall': 'brick', 'GrassTerrace': 'slope',
         'ReflectiveRedWhite': 'reflector'}
KIT = json.loads((Path(__file__).resolve().parents[3]/'src/content/landscape-kit.json').read_bytes())
CLAY = np.asarray(next(f['pitch'] for f in KIT['finishes'] if f['id'] == 'path.clay')) * [8, 16]


def finish(name, colour):
    if colour in TILES:
        return TILES[colour]
    if name == 'TS_ZE_SF_Lamp_Lenses':
        return 'diffuser'
    if (name.startswith(('TS_ZE_SF_Sign_', 'TS_ZE_SF_Gantry_Sign', 'TS_ZE_SF_Gantry_Bezel'))
            and not name.endswith('_Poles')):
        return 'sign'
    if name == 'ZE_Sign_Zhiyuan_Gold':
        return 'gilding'
    if colour == 'LedGreenGlow':
        return 'display'
    if colour in ('StainlessSteel', 'LampHousingSilver', 'GantryWhiteSteel', 'GoldSignZhiyuan'):
        return 'metal'
    if colour.startswith('Sign') or colour.startswith('Fence'):
        return 'enamel'
    if '_Mark_' in name or '_SpeedBump_' in name:
        return 'paint'
    return 'mineral'


def tile(kind):
    # Seamless masonry and joint relief. Periodic distances permit wrap
    # filtering and anisotropic mipmaps without a visible per-tile border.
    if kind == 'reflector':
        # Red and pearl retroreflective bands from materials.py. Use
        # the same 9.2 repetitions per metre in the object's X+Y+Z frame.
        rgb = np.array([[228, 228, 223], [189, 34, 32]], dtype='u1')
        out = io.BytesIO()
        Image.fromarray(np.repeat(np.repeat(rgb[None, :, :], 4, 0), 32, 1)).save(out, 'PNG')
        return out.getvalue()
    rng = np.random.default_rng(58864)
    size = 384
    v, u = (np.indices((size, size))+.5)/size
    if kind == 'rubble':
        centers = rng.uniform(size=(102, 2))
        d, i = cKDTree(centers, boxsize=1).query(np.stack([u, v], axis=2), k=2)
        seam = np.minimum(1., (d[:, :, 1]-d[:, :, 0])*125)
        base = (147+105*seam)*rng.uniform(.72, 1.08, len(centers))[i[:, :, 0]]
        base += 28*(seam-np.roll(seam, 1, axis=0))
    elif kind == 'slope':
        base = 219+12*np.sin(u*4*np.pi)+8*np.sin((v+.3*np.cos(u*6*np.pi))*6*np.pi)
    else:
        w, h = {'brick': (8, 28), 'paving': (8, 16), 'guide': (16, 2)}[kind]
        y = v*h
        x = u*w+np.floor(y)%2*.5
        dx = np.abs(x-np.rint(x))
        dy = np.abs(y-np.rint(y))*w/h
        joint = np.minimum(dx, dy)
        tint = rng.uniform(.88, 1., (w, h))[x.astype(int)%w, y.astype(int)]
        base = 249*tint
        base[joint < .028] = 169 if kind != 'brick' else 201
        if kind == 'guide':
            base += np.clip((dx-.19)*225, -37, 6)
    a = np.clip(base+rng.normal(0, 16 if kind == 'slope' else 6, u.shape), 0, 255)
    image = io.BytesIO()
    Image.fromarray(a.astype('u1')).save(image, 'JPEG', quality=88)
    return image.getvalue()


def role(name):
    if 'Stairs' in name:
        return 'stair'
    if 'Sidewalk' in name or 'Kerb' in name or 'Mark_' in name or 'Grass' in name:
        return 'floor'
    if 'Wall' in name or 'Fence' in name:
        return 'wall'
    if 'Pole' in name or 'Gantry' in name:
        return 'column'
    return 'furniture'


def corners(t, kind):
    # Reuse vertices only when their positions, normals AND UVs agree.
    p = t.reshape(-1, 3)-ORIGIN
    n = np.repeat(normal(t), 3, axis=0)
    frame = [np.round(p, 5), np.rint(n*127)]
    if kind in TILES.values():
        x, y, z = p.T
        period = {'rubble': 3.45, 'brick': 1.92, 'paving': CLAY, 'guide': .8, 'slope': 4.5, 'reflector': 1}[kind]
        uv = np.stack([np.where(abs(n[:, 0]) > .75, z, x),
                       np.where(abs(n[:, 1]) > .75, z, -y)], axis=1)
        if kind == 'reflector':
            uv[:, 0] = (x-z+y+ORIGIN[0]-ORIGIN[2]+6.13)*9.2
            uv[:, 1] = .5
        frame.append(np.round(uv/period, 5))
    u, ind = np.unique(np.column_stack(frame), axis=0, return_inverse=True)
    return u, ind.reshape(-1)


def bundle(batches, tree_names):
    doc = dict(asset=dict(version='2.0', generator='Wushan / zijing_east',
                          copyright='Fnw-quqi · PR 60 / OpenStreetMap contributors · glyphs Noto Sans CJK (OFL 1.1)'),
               extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'],
               buffers=[], nodes=[], meshes=[], materials=[], accessors=[], bufferViews=[],
               images=[], textures=[], scenes=[dict(nodes=[])], scene=0)
    blob = bytearray()

    def view(b, **kw):
        doc['bufferViews'].append(dict(buffer=0, byteOffset=len(blob), byteLength=len(b), **kw))
        blob.extend(b)
        blob.extend(bytes(-len(blob) % 4))
        return len(doc['bufferViews'])-1

    def accessor(a, code, shape, **kw):
        buf = view(a.tobytes(), **({'byteStride': 4} if code == 5120 else {}))
        doc['accessors'].append(dict(bufferView=buf, componentType=code, count=len(a), type=shape, **kw))
        return len(doc['accessors'])-1

    records, groups = {}, defaultdict(list)
    digest_by_file = {}
    for name, (t, colour) in batches.items():
        kind = finish(name, colour)
        key = SITE+'.'+digest(name.encode())[:20]
        src = 'street_furniture.py' if name.startswith('TS_') else 'hardscape.py'
        if src not in digest_by_file:
            digest_by_file[src] = digest((SOURCE/src).read_bytes())
        records[key] = dict(id=key, name=name, mesh=name, role=role(name),
                            collection='TS_ZE · 紫荆桥东引道沿街精修',
                            source=src, sha256=digest_by_file[src], materials=[], triangles=0, draw=[],
                            bounds=[t.min((0, 1)).tolist(), t.max((0, 1)).tolist()])
        # The three guardrail batches alone span 160 m. Keep these, decals,
        # and mineral details culled independently of the western gantry.
        cell = np.floor((t[:, :, 0].mean(1)-556)/76).astype(int).clip(0, 2)
        if kind in ('display', 'diffuser', 'guide', 'brick', 'slope', 'reflector', 'sign', 'gilding'):
            cell[:] = 0
        for i in np.unique(cell):
            vertices, ix = corners(t[cell == i], kind)
            rgb = np.frombuffer(bytes.fromhex(PIGMENT[colour]), 'u1')/255.
            linear = np.where(rgb <= .04045, rgb/12.92, ((rgb+.055)/1.055)**2.4)
            if kind == 'diffuser':
                linear *= .81  # Shared street lamp glass and night glow
            groups[int(i), kind].append((key, vertices, linear, ix))

    palette = sorted({k for _, k in groups})
    for kind in palette:
        finish_kind = {'sign': 'enamel', 'gilding': 'metal'}.get(kind, kind)
        r, m = {'metal': (.44, .59), 'enamel': (.56, .13), 'display': (.55, .05),
                'reflector': (.29, 0.)}.get(finish_kind, (.87, 0.))
        pbr = dict(metallicFactor=m, roughnessFactor=r)
        if kind in TILES.values():
            pbr['baseColorTexture'] = dict(index=len(doc['textures']))
            doc['textures'].append(dict(source=len(doc['images'])))
            doc['images'].append(dict(bufferView=view(tile(kind)), mimeType='image/png' if kind == 'reflector' else 'image/jpeg'))
        mat = dict(name='eastapproach_'+kind, pbrMetallicRoughness=pbr, doubleSided=True)
        if kind == 'display':
            mat['emissiveFactor'] = [.015, .42, .085]
        doc['materials'].append(mat)
    for (cell, kind), group in sorted(groups.items()):
        offset = start = 0
        node = f'eastapproach_{cell}_{kind}'
        idx, rgba, spans = [], [], []
        for key, data, linear, ix in group:
            record = records[key]
            count = len(ix)//3
            record['triangles'] += count
            record['draw'].append(dict(node=node, firstFace=start, faces=count))
            if palette.index(kind) not in record['materials']:
                record['materials'].append(palette.index(kind))
            spans.append([start, count, key])
            rgba.append(np.broadcast_to(np.r_[linear, 1.], (len(data), 4)))
            idx.append(ix+offset)
            offset += len(data)
            start += count
        vert = np.concatenate([r[1] for r in group])
        p = vert[:, :3].astype('<f4')
        n = np.zeros((len(p), 4), dtype='i1')
        n[:, :3] = vert[:, 3:6]
        rgba = np.rint(np.concatenate(rgba)*65535).astype('<u2')
        attrs = dict(POSITION=accessor(p, 5126, 'VEC3', min=p.min(0).tolist(), max=p.max(0).tolist()),
                     NORMAL=accessor(n, 5120, 'VEC3', normalized=True),
                     COLOR_0=accessor(rgba, 5123, 'VEC4', normalized=True))
        if vert.shape[1] == 8:
            attrs['TEXCOORD_0'] = accessor(vert[:, 6:].astype('<f4'), 5126, 'VEC2')
        short = len(p) < 65536
        ix = accessor(np.concatenate(idx).astype('<u2' if short else '<u4'), 5123 if short else 5125, 'SCALAR')
        prim = dict(attributes=attrs, material=palette.index(kind), indices=ix)
        i = len(doc['nodes'])
        extras = dict(sourceSpans=spans)
        # A sign can lose individual strokes or a zebra crossing entire
        # stripes when its small triangles cross a distance threshold.
        if kind in ('sign', 'display', 'gilding'):
            extras.update(siteZone='sign', keepGlyphs=True)
        if kind in ('paint', 'slope'):
            extras.update(keepSurface=True)
        doc['nodes'].append(dict(name=node, mesh=i, extras=extras))
        doc['meshes'].append(dict(primitives=[prim]))
        doc['scenes'][0]['nodes'].append(i)
    doc['buffers'].append(dict(byteLength=len(blob)))
    header = compact(doc)
    header += b' '*(-len(header)%4)
    data = struct.pack('<4sIII4s', b'glTF', 2, 28+len(header)+len(blob), len(header), b'JSON')
    data += header+struct.pack('<I4s', len(blob), b'BIN\0')+blob
    ledger = dict(schema=1, id=SITE, objects=list(records.values()), saplings=tree_names,
                  materials=[m['name'] for m in doc['materials']])
    print(sum(o['triangles'] for o in records.values()), 'tris in', len(groups), 'batches')
    return gzip.compress(data, compresslevel=8, mtime=0), ledger
