# SPDX-License-Identifier: MIT
"""Install just TS-013 against the current atlas. Without --install, verify every output byte."""
import argparse
import gzip
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent), str(HERE.parent/'huashan')]
from contact import assemble
from gzip_stamp import pinned
from model import bake, SITE
from rebase import ATLAS, PUBLIC, compact, digest, put, ref, zipped

MODEL = 'models/northfield.glb.gz'
LAYER = 'campus/northfield.bin.gz'
BOOK = Path('content/authoring/districts')
INDEX = BOOK/'index.json'


def catalog(ledger, sha):
    sites = json.loads(INDEX.read_bytes())
    records = ledger['objects']
    ledger['glbSHA256'] = sha
    ledger['sha256'] = digest(compact(sorted(ledger['sources'].items())))
    page = pinned(gzip.compress(compact(ledger), compresslevel=8, mtime=0))
    label = '泰山 · 东区运动场北侧'
    site = dict(id=SITE, name=label, area='taishan', codes=['TS-013'], collection=label, asset='northfield',
                owner='district.northfield.ground',
                anchors=['district.northfield.'+k for k in ('fitness', 'court', 'board')],
                source='Fnw-quqi / scau-four-seasons #59 @ 2394e27 + campus/fields.py',
                status='installed', parcel=None,
                note='三片球场共用红色面层，西南双扇门可通行。跑道外圈从北侧接入，树木复用四季植栽。',
                objects=len(records), bytes=len(page), digest=digest(page), glbSHA256=sha, sha256=ledger['sha256'],
                bounds=[[fn(r['bounds'][j][i] for r in records) for i in range(3)] for j, fn in enumerate([min, max])])
    sites['sites'][:] = [s for s in sites['sites'] if s['id'] != SITE]+[site]
    sites['sites'].sort(key=lambda s: s['id'])
    return {INDEX: (json.dumps(sites, ensure_ascii=False, allow_nan=False, indent=2)+'\n').encode(),
            BOOK/(SITE+'.json.gz'): page}


def build(mesh_path, survey_path):
    atlas = json.loads(ATLAS.read_bytes())
    keys = {r['path']: r['sha256'] for r in atlas['layers']}
    survey = json.loads(survey_path.read_bytes())
    export = json.loads(gzip.decompress(mesh_path.read_bytes()))
    if (survey['geometry'] != atlas['geometry']['sha256'] or survey['road'] != keys['campus/roadbed.bin.gz']
            or export['survey'] != digest(survey_path.read_bytes())):
        raise ValueError('Stale survey. Run survey.ts and the Blender pass again')
    for file, sha in export['sources'].items():
        if file.startswith('/') or '..' in Path(file).parts or not file.startswith('src/'):
            raise ValueError('Unexpected source path')
        if digest((HERE.parents[3]/file).read_bytes()) != sha:
            raise ValueError('Rebuild after source edit: '+file)
    model, ledger = bake(export)
    sha = digest(model)
    head, body = assemble(export, survey, atlas, sha)
    layer = pinned(zipped(dict(schema=1, name='northfield', geometry=survey['geometry'],
                               contact=atlas['contact']['sha256'], parentLayer=keys['campus/architecture.bin.gz'],
                               models={'northfield': sha}, regions={'northfield': [566, 230, 669, 453]}, **head), body))
    existing = next((r for r in atlas['layers'] if r['path'] == LAYER), None)
    if existing:
        existing.update(ref(LAYER, layer))
    else:
        atlas['layers'].append(ref(LAYER, layer))
    mount = head['placements'][0]
    print(f"{len(head['pages'])} contact pages, {len(mount['survey']['grid'])} grades, {len(mount['saplings'])} trees")
    print(f'{len(model):,} + {len(layer):,} bytes. Model {sha}')
    return {**catalog(ledger, sha), PUBLIC/MODEL: model, PUBLIC/LAYER: layer,
            ATLAS: json.dumps(atlas, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()+b'\n'}


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('survey', type=Path)
    cli.add_argument('mesh', type=Path)
    cli.add_argument('--install', action='store_true')
    args = cli.parse_args()
    for path, data in build(args.mesh, args.survey).items():
        if args.install:
            put(path, data)
        elif path.read_bytes() != data:
            raise SystemExit('Mismatch: '+str(path))
