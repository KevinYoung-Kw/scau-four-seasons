# SPDX-License-Identifier: MIT
"""Refresh the active gate's material and lighting bindings without touching other districts."""
from pathlib import Path
import argparse
import gzip
import json
import sys

sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'sitefit'))
from fixed import Model, read, require, sha256
from laps import build
from practicals import profile


def finish():
    root = Path('content/authoring')
    key = 'huijinggate'
    site, = (r for r in read(root/'districts/index.json')['sites'] if r['asset']==key)
    data = (root/'districts/taishan-huijinggate.json.gz').read_bytes()
    require(sha256(data).hexdigest()==site['digest'], 'Wrong gate inventory')
    plan = profile(key,site,json.loads(gzip.decompress(data)))
    cfg = read(Path('content/packs/campus.taishan.json'))
    model, = (e for e in cfg['entities'] if e['id']==site['owner'])
    path = 'models/huijinggate.glb.gz'
    payload = (Path('public')/path).read_bytes()
    projection,stats = build(Model(dict(asset=key,path=path,origins=[model['p']],sha256=site['glbSHA256'],
                              bytes=len(payload),rawBytes=len(gzip.decompress(payload)))))
    print(key,stats)
    require(projection['parts'] and not stats['unresolved'], 'Review the overlapping materials')
    book = root/'campus-art.json'
    index = read(book)
    layer = gzip.compress(json.dumps(projection,separators=(',',':'),ensure_ascii=False).encode(),
                          compresslevel=9,mtime=0)
    row = index[key]
    row.update(model=site['glbSHA256'],sha256=sha256(layer).hexdigest(),bytes=len(layer))
    def pretty(obj):
        return (json.dumps(obj,ensure_ascii=False,allow_nan=False,indent=2)+'\n').encode()
    return {Path('public')/row['path']:layer,book:pretty(index),
            Path('content/lighting/huijinggate.json'):pretty(plan)}


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--install',action='store_true')
    args = parser.parse_args()
    for dest,raw in finish().items():
        if args.install:
            dest.write_bytes(raw)
        elif dest.read_bytes()!=raw:
            raise SystemExit('Mismatch: '+str(dest))
