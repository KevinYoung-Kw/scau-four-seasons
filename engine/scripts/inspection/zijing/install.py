# SPDX-License-Identifier: MIT
"""Run from engine/. Install the signed GLB and the corresponding contact layer together."""
import argparse
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent), str(HERE.parent/'huashan'), str(HERE.parents[3]/'src/campus/addons/zijing_detail')]

import contact
import retire
import visual
from gzip_stamp import pinned
from rebase import ATLAS, PUBLIC, digest, put, ref, zipped

MODEL = 'models/zijingspan.glb.gz'
LAYER = 'campus/zijing.bin.gz'


def create(bridge):
    atlas = json.loads(ATLAS.read_bytes())
    architecture = next(r['sha256'] for r in atlas['layers'] if r['path'] == 'campus/architecture.bin.gz')
    placement = retire.cut(atlas)
    head, data = contact.build()
    model = pinned(visual.bundle(bridge))
    sha = digest(model)
    placement['sha256'] = sha
    header = dict(schema=1, name='zijing', geometry=atlas['geometry']['sha256'],
                  contact=atlas['contact']['sha256'], parentLayer=architecture,
                  models={'zijingspan': sha}, placements=[placement],
                  regions={'zijingspan': [259, 472, 559, 497]}, **head)
    layer = pinned(zipped(header, data))
    layers = atlas['layers']
    existing = next((r for r in layers if r['path'] == LAYER), None)
    if existing:
        existing.update(ref(LAYER, layer))
    else:
        layers.append(ref(LAYER, layer))
    print(f"{len(head['pages'])} pages, {len(layer):,} bytes. Model {sha}")
    return {PUBLIC/MODEL: model, PUBLIC/LAYER: layer,
            ATLAS: json.dumps(atlas, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()+b'\n'}


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('bridge', type=Path)
    cli.add_argument('--install', action='store_true')
    args = cli.parse_args()
    for path, payload in create(args.bridge).items():
        if args.install:
            put(path, payload)
        elif path.read_bytes() != payload:
            raise SystemExit('Mismatch: '+str(path))
