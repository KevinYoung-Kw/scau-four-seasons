# SPDX-License-Identifier: MIT
"""Incrementally bind #60 to a signed campus, retaining the span and the original road."""
import argparse
import gzip
import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent), str(HERE.parent/'huashan'),
                str(HERE.parents[3]/'src/districts/taishan/zijing_east')]

import contact
import legacy
import overprint
import plants
import mesh
from fit import place
from gzip_stamp import pinned
from mesh import ASSET, SITE, ORIGIN
from rebase import ATLAS, PUBLIC, compact, digest, put, ref, zipped

MODEL = 'models/eastapproach.glb.gz'
LAYER = 'campus/eastapproach.bin.gz'
BOOK = Path('content/authoring/districts')
INDEX = BOOK/'index.json'
TITLE = '紫荆桥东引道 · 测速架至芷园'
OWNER = 'district.eastapproach.street'


def pretty(data):
    return (json.dumps(data, ensure_ascii=False, allow_nan=False, indent=2)+'\n').encode()


def district(tops):
    entities = [dict(id=OWNER, name=TITLE, p=ORIGIN, view=dict(kind='model', asset=ASSET))]
    for code, name, x, z, aim, aliases in [
        ('gantry', '紫荆桥东引道 · 测速架', 602., 473.58, [588.64, 6.85, 477.96], ['紫荆桥东引道', '测速识别区']),
        ('crossing', '芷园南侧 · 斑马线', 758.9, 472.82, [747., .41, 477.5], ['芷园南路口', '芷园斑马线', '芷园南侧'])]:
        y = round(float(tops['walk'].sample(x, z, -99)), 3)
        if y < -10:
            raise ValueError('Recheck sidewalk at '+name)
        entities.append(dict(id='district.eastapproach.'+code, name=name, p=[x, y, z],
                             anchor=dict(travel=True, target=aim, aliases=aliases), tags=['district.taishan']))
    # The road grid stops just outside the raised kerb. Route the last
    # 2.42 m on foot, sampling the same support as the landing.
    gantry = next(e for e in entities if e['id'] == 'district.eastapproach.gantry')
    x, y, _ = gantry['p']
    walk = dict(id='walk.'+gantry['id'], site='district.eastapproach', destination=gantry['id'], walkOnly=True,
                points=[[x, 2.764, 476.], [x, 2.736, 475.05], [x, y, 474.50], gantry['p']])
    return dict(schema=1, id='campus.eastapproach', map='campus', title=TITLE, paths=[walk],
                requires=['campus.zijing', 'campus.taishan'], models={ASSET:MODEL}, entities=entities)


def catalog(ledger, sha, pack):
    catalog = json.loads(INDEX.read_bytes())
    records = ledger['objects']
    ledger['glbSHA256'] = sha
    ledger['sha256'] = digest(compact(sorted({(r['source'], r['sha256']) for r in records})))
    page = pinned(gzip.compress(compact(ledger), compresslevel=8, mtime=0))
    site = dict(id=SITE, name=TITLE, area='taishan', codes=[], collection='TS_ZE · 紫荆桥东引道沿街精修',
                asset=ASSET, owner=OWNER, anchors=[a['id'] for a in pack['entities'] if 'anchor' in a],
                source='Fnw-quqi / scau-four-seasons #60 · src/districts/taishan/zijing_east',
                status='installed', parcel=None,
                note='沿用紫荆桥、支路与现行纵坡。测速架及设施按作者相对位置布置，树池对齐树根。点位未经实地测绘。',
                objects=len(records), bytes=len(page), digest=digest(page), glbSHA256=sha, sha256=ledger['sha256'],
                bounds=[[fn(r['bounds'][j][i] for r in records) for i in range(3)] for j, fn in enumerate([min, max])])
    catalog['sites'] = sorted([s for s in catalog['sites'] if s['id'] != SITE]+[site], key=lambda s: s['id'])
    return {INDEX: pretty(catalog), BOOK/(SITE+'.json.gz'): page}


def assemble(work, survey):
    atlas = json.loads(ATLAS.read_bytes())
    keys = {r['path']: r['sha256'] for r in atlas['layers']}
    if 'campus/zijing.bin.gz' not in keys:
        raise ValueError('Install the Zijing bridge layer first')
    mount = legacy.cuts(atlas, survey['patch'])
    bed, batches = place(survey, work)
    tops, header, raw = contact.build(bed, batches)
    moves, rows, names = plants.plant(work, bed, tops, survey)
    overprint.finish(bed, batches)
    glb, ledger = mesh.bundle(batches, names)
    model = pinned(glb)
    sha = digest(model)
    mount.update(sha256=sha, saplings=rows, trees=moves)
    header.update(schema=1, name=ASSET, geometry=atlas['geometry']['sha256'],
                  contact=atlas['contact']['sha256'], parentLayer=keys['campus/architecture.bin.gz'],
                  models={ASSET:sha}, placements=[mount], regions={ASSET:[557, 464, 785, 504]})
    layer = pinned(zipped(header, raw))
    current = next((r for r in atlas['layers'] if r['path'] == LAYER), None)
    if current:
        current.update(ref(LAYER, layer))
    else:
        atlas['layers'].append(ref(LAYER, layer))
    print(f'{len(model):,} + {len(layer):,} bytes. Model {sha}')
    pack = district(tops)
    return {**catalog(ledger, sha, pack), PUBLIC/MODEL: model, PUBLIC/LAYER: layer,
            Path('content/packs/campus.eastapproach.json'):pretty(pack),
            ATLAS:json.dumps(atlas, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()+b'\n'}


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('geometry', type=Path)
    cli.add_argument('survey', type=Path)
    cli.add_argument('--install', action='store_true')
    args = cli.parse_args()
    with np.load(args.geometry, allow_pickle=False) as src:
        for path, data in assemble(src, json.loads(args.survey.read_bytes())).items():
            if args.install:
                put(path, data)
            elif path.read_bytes() != data:
                raise SystemExit('Mismatch: '+str(path))
