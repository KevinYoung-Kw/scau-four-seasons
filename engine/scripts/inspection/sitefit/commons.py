# SPDX-License-Identifier: MIT
"""Compile finish masks for indexed, vertex-coloured campus meshes.

Only a survey's named nodes and its own linear face colours can select a
surface. The output is keyed by the compressed model digest. Unknown revisions
render with their original material until this check is run on the new GLBs.
"""
import argparse
import gzip
from hashlib import sha256
from pathlib import Path

import numpy as np

from decks import GRAIN, profile
from fixed import Model, read, require, write

TURF, RUBBER, MINERAL, ASPHALT, BANK = 4, 5, 6, 7, 8
# Keep authored joints, crest/corner marks, threshold strips and planter rims.
# Axes are in game XZ. This is the same .094 rad turn as the stadium frame.
TRACK = 'hstrack-track-0'
SURFACES = {
    TRACK: (.094, {
        TURF: '112d16 05140d 133614 06130b 0e2e1a 092a1a',
        RUBBER: '6c1111 6f1111 6b1010 6f1010 791311 791211 690f0e',
        MINERAL: 'b8b39d 676858',
    }),
    'hsactivity-614119144-2': (0, {MINERAL: '8e826b 958670 9d8d74 9c8e77 766146 8a7c67'}),
    'hsnorth-court-mesh': (0, {MINERAL: '7f796d 797365 827c73 7f7769'}),
    'hscourts-entries-mesh': (0, {MINERAL: '958e85 928b80 8e8880'}),
    'hscourts-entries-scene': (0, {GRAIN: 'ad9f8a'}),
    'hsyard-lake-mesh': (0, {BANK: '182508 121d08 23300c',
                              MINERAL: '917f69 6a6252 93856c aca58e 8e8065'}),
    'hsyard-court-mesh': (0, {BANK: '19290b 1c2d0e 192c0c 1a2d0d 192b0b'}),
    'hsyard-west-bank': (0, {BANK: ' '.join(bytes((24+i,43+i,9+i)).hex() for i in range(-7,8)),
                              MINERAL: '867f6f'}),
    'hslane-court-mesh': (0, {BANK: '24360e 27390e 273a0f'}),
    'hsarch-banks': (0, {MINERAL: '978067'}),
    'hsarch-613986242-0': (0, {MINERAL: '978067 ceb890 c6ad88 987f6f'}),
}
for key in ('hsyard', 'hslane', 'hscourts', 'hsnorth', 'hsactivity'):
    SURFACES[key+'-road_mesh-0'] = (0, {ASPHALT: '202426'})
# The lower court's former east mesh is now textured by the #48 quay
# material. Do not stack the procedural grain on the authored asphalt.
SURFACES['hsyard-east-mesh'] = (0, {ASPHALT: '202426'})
for plot in ('693383725','912254646','912254647'):
    SURFACES[f'hstrack-court{plot}-0'] = (.094, {RUBBER: '173e2e 093f52'})


def select(part, styles):
    pos = part.local[part.index]
    n = np.cross(pos[:,1]-pos[:,0],pos[:,2]-pos[:,0])
    rgb = np.rint(part.attrib('COLOR_0')[:,:3]*255).astype('i4')
    ink = (rgb @ [65536,256,1])[part.index]
    slope = np.linalg.norm(n,axis=1)
    take = np.zeros(len(n),dtype='u1')
    for kind, values in styles.items():
        # The sloped aprons turn through 15 degrees at the two landings.
        limit = {MINERAL:.96, ASPHALT:.94, BANK:.24}.get(kind,.99)
        up = (n[:,1] > limit*slope) & (n[:,1] > .001)
        match = up & np.isin(ink,[int(v,16) for v in values.split()]).all(axis=1)
        require(match.any() and not take[match].any(), part.node['name']+' finish not found or duplicated')
        take[match] = kind
    # Some shared boundary vertices also form a steep bank. Keep a small
    # unpainted collar on the steep side. Never push tile detail onto a wall.
    vertices = np.zeros(len(part.local),dtype=bool)
    vertices[part.index[take>0]] = True
    boundary = (take==0) & vertices[part.index].all(axis=1)
    if boundary.any():
        exclude = np.zeros_like(vertices)
        exclude[part.index[boundary]] = True
        edge = exclude[part.index].any(axis=1) & (take>0)
        require(n[edge,1].sum()<n[take>0,1].sum()*.03, 'Excessive shared edges')
        take[edge] = 0
    return take,n[:,1]*.5


def build(root):
    out = {}
    names = set()
    for key in sorted({name.split('-')[0] for name in SURFACES}):
        rel = read(root/'content/packs/campus.hsroads.json')['models'][key]
        raw = (root/'public'/rel).read_bytes()
        digest = sha256(raw).hexdigest()
        meta = dict(asset=key,path=rel,sha256=digest,bytes=len(raw),
                    rawBytes=len(gzip.decompress(raw)),origins=[[0,0,0]])
        model = Model(meta,root)
        parts = []
        for p in model.parts():
            name = p.node['name']
            if name not in SURFACES:continue
            require(name not in names and p.material['name']=='Huashan' and p.albedo is None and
                    not p.repeated and 'COLOR_0' in p.prim['attributes'], 'Changed mesh '+name)
            names.add(name)
            axis, styles = SURFACES[name]
            selected, area = select(p,styles)
            if name == TRACK:
                require(7100 < area[selected==TURF].sum() < 7400,'Unexpected pitch coverage')
            parts.append(profile(p,selected,axis))
            print(name,np.count_nonzero(selected),'faces,',round(area[selected>0].sum(),1),'m²')
        out[key] = dict(sha256=digest,parts=parts)
    require(names==set(SURFACES),'Unmatched nodes '+str(set(SURFACES)-names))
    return out


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine',type=Path,default=Path.cwd())
    parser.add_argument('target',type=Path)
    args = parser.parse_args()
    write(args.target,build(args.engine))
