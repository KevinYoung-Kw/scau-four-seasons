# SPDX-License-Identifier: MIT
"""Build the drivable delivery truck from PR 48 without importing its archived map."""
import argparse
import gzip
import json
from pathlib import Path
import struct
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3]/'tools/gamekit'))
import truck_ride as truck

sys.path.insert(0, str(Path(__file__).resolve().parent))
from gzip_stamp import pinned


def calibrate(data, ride):
    # Read the same unscaled GLB that the runtime will mount. Include hub
    # caps and both tyres of each dual rear wheel, as measureTyres does.
    n, = struct.unpack_from('<I', data, 12)
    doc = json.loads(data[20:20+n])
    parts = {}
    for node in doc['nodes']:
        name = node['extras']['ws_part']
        if not name.startswith(('wheel', 'door', 'glassDoor')):
            continue
        pivot = node['translation']
        prim, = doc['meshes'][node['mesh']]['primitives']
        xyz = doc['accessors'][prim['attributes']['POSITION']]
        box = {side: [round(a+b, 7) for a, b in zip(pivot, xyz[side])] for side in ('min', 'max')}
        box['size'] = [round(b-a, 7) for a, b in zip(box['min'], box['max'])]
        parts[name] = dict(pivot=pivot, box=box)
    cabin = ride['cabin']
    leaves = [part['box'] for key, part in parts.items() if 'door' in key.lower()]
    cabin['door']['span'] = [min(b['min'][1] for b in leaves), max(b['max'][1] for b in leaves)]
    for axle, key in [('F', 'track'), ('R', 'rearTrack')]:
        cabin[key] = round(parts['wheel'+axle+'R']['pivot'][0]-parts['wheel'+axle+'L']['pivot'][0], 7)
    cabin['tyres'] = []
    for suffix in ('FL', 'FR', 'RL', 'RR'):
        box = parts['wheel'+suffix]['box']
        centre = (box['min'][0]+box['max'][0])*.5
        offset = centre-parts['wheel'+suffix]['pivot'][0]
        cabin['tyres'].append(dict(width=box['size'][0], outset=round(offset*(1 if suffix[1]=='R' else -1), 7)))
    return dict(track=cabin['track'], rearTrack=cabin['rearTrack'], parts=parts,
                **{k: ride[k] for k in ('frontHub', 'rearHub', 'wheelRadius')})


def build():
    raw, stats = truck.compile_model()
    profile = json.loads(Path('content/vehicles/parking.json').read_bytes())
    van = truck.entity(profile['parking'])
    van['tags'].extend(['parcel42', 'garage.additional'])
    # Cab access is high above the axles. The empty box has a low load
    # floor. Use an unloaded handling estimate rather than the seat height.
    cabin = van['ride']['cabin']
    cabin['loadHeight'] = .99
    # The walk from the parcel lane (huashan.bay) ends at the driver's
    # step (huashan.driver). Leave nose first, away from the raised dock.
    van['ride']['access'] = dict(entry=[-999.95, .27, -287.52],
                                 stand=[-996.396, .27, -289.192], exit=1)
    spec = calibrate(raw, van['ride'])
    model = 'models/'+truck.MODEL+'.glb.gz'
    pack = dict(schema=1, id='campus.parcel42', title='华山 9 栋 · 厢式轻卡',
                map='campus', requires=['campus.hsroads', 'campus.paths'], models={truck.MODEL: model}, entities=[van])
    print(stats)
    return {Path('public')/model: pinned(gzip.compress(raw, compresslevel=6, mtime=0)),
            Path('content/vehicles/hsparcel42.json'): (json.dumps(spec, indent=2, allow_nan=False)+'\n').encode(),
            Path('content/packs/campus.parcel42.json'):
                (json.dumps(pack, ensure_ascii=False, indent=2, allow_nan=False)+'\n').encode()}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--install', action='store_true')
    args = parser.parse_args()
    for path, data in build().items():
        if args.install:
            path.write_bytes(data)
        elif path.read_bytes() != data:
            raise SystemExit('Rebuild and check '+str(path))
