# SPDX-License-Identifier: MIT
"""Sign one repeatable contact + model pair. Run from engine/ after survey.ts."""
import argparse
import gzip
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent), str(HERE.parent/'huashan')]

import contact
import station
from frontage import placement
from gzip_stamp import pinned
from rebase import ATLAS, PUBLIC, compact, digest, put, ref, zipped

MODEL = 'models/tsexpress.glb.gz'
LAYER = 'campus/tsexpress.bin.gz'


BOOK = Path('content/authoring/districts')
INDEX = BOOK/'index.json'
SITE = 'taishan-express'


def catalog(ledger, sha):
    catalog = json.loads(INDEX.read_bytes())
    records = ledger['objects']
    ledger.pop('yard')
    ledger['glbSHA256'] = sha
    ledger['sha256'] = digest(compact(sorted({(r['source'], r['sha256']) for r in records})))
    page = pinned(gzip.compress(compact(ledger), compresslevel=8, mtime=0))
    label = '泰山 · 校园通快递服务中心'
    site = dict(id=SITE, name=label, area='taishan', codes=[], collection=label, asset='tsexpress',
                owner='district.tsexpress.station',
                anchors=['district.tsexpress.'+k for k in ('hall', 'aisle', 'counter', 'canopy')],
                source='FeiYi-od / scau-four-seasons #56 @ 6a16f86 + frontage.py',
                status='installed', parcel=None,
                note='创客空间北侧泰山一路。主厅和蓝棚位置按游戏地形推定，保留原有 18 栋、楼梯及门厅。',
                objects=len(records), bytes=len(page), digest=digest(page), glbSHA256=sha, sha256=ledger['sha256'],
                bounds=[[fn(r['bounds'][j][i] for r in records) for i in range(3)] for j, fn in enumerate([min, max])])
    sites = catalog['sites']
    sites[:] = [s for s in sites if s['id'] != SITE]+[site]
    sites.sort(key=lambda s: s['id'])
    print(len(records), 'mapped objects')
    return {INDEX: (json.dumps(catalog, ensure_ascii=False, allow_nan=False, indent=2)+'\n').encode(),
            BOOK/(SITE+'.json.gz'): page}


def assemble(glb, survey):
    atlas = json.loads(ATLAS.read_bytes())
    keys = {r['path']: r['sha256'] for r in atlas['layers']}
    head, raw, art = contact.build(survey)
    ledger = dict(schema=1, id=SITE, yard=digest((HERE/'frontage.py').read_bytes()))
    model = pinned(station.pack(station.Archive(glb), art, ledger))
    sha = digest(model)
    mount = placement(survey, keys['campus/roadbed.bin.gz'], atlas['geometry']['sha256'], sha)
    header = dict(schema=1, name='tsexpress', geometry=atlas['geometry']['sha256'],
                  contact=atlas['contact']['sha256'], parentLayer=keys['campus/architecture.bin.gz'],
                  models={'tsexpress': sha}, placements=[mount],
                  regions={'tsexpress': [1069, 640, 1137, 650]}, **head)
    layer = pinned(zipped(header, raw))
    existing = next((r for r in atlas['layers'] if r['path'] == LAYER), None)
    if existing:
        existing.update(ref(LAYER, layer))
    else:
        atlas['layers'].append(ref(LAYER, layer))
    print(f"{len(head['pages'])} contact pages, {len(mount['survey']['grid'])} grades, {len(mount['trees'])} trees")
    print(f'{len(model):,} + {len(layer):,} bytes. Model {sha}')
    return {**catalog(ledger, sha), PUBLIC/MODEL: model, PUBLIC/LAYER: layer,
            ATLAS: json.dumps(atlas, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()+b'\n'}


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('station', type=Path)
    cli.add_argument('survey', type=Path)
    cli.add_argument('--install', action='store_true')
    args = cli.parse_args()
    for path, data in assemble(args.station, json.loads(args.survey.read_bytes())).items():
        if args.install:
            put(path, data)
        elif path.read_bytes() != data:
            raise SystemExit('Mismatch: '+str(path))
