# SPDX-License-Identifier: MIT
"""Verify full-release and endpoint stamps before writing the local presentation package."""
import argparse,gzip,struct,json,re
from pathlib import Path
from hashlib import sha256
from flight_inputs import capture_inputs, raster_code

def checked(cond,reason):
    if not cond:raise ValueError(reason)

def read(p):return json.loads(p.read_bytes())
def digest(v):return sha256(v).hexdigest()

def verify(path,r,geometry):
    raw=path.read_bytes()
    checked(len(raw)==r['bytes'] and digest(raw)==r['sha256'],'Changed aerial output '+path.name)
    d=gzip.decompress(raw)
    n=struct.unpack('<I',d[:4])[0]
    h=json.loads(d[4:4+n])
    checked(h['schema']==1 and h['geometry']==geometry and h['box']==r['box'] and n<=4096 and
            n+4+h['heightBytes']+h['albedo']==len(d),'Invalid aerial payload '+path.name)
    return raw

def install(base,detail,target):
    book=target/'content/authoring'
    assets=target/'public/campus'
    atlas=read(target/'content/campus/atlas.json')
    a=read(base/'overflight.json')
    d=read(detail/'regions.json')
    checked(a.get('code') == raster_code(), 'Rebake after changing the terrain rasterizer')
    checked(a.get('inputs') == capture_inputs(base), 'Survey changed since baking')
    for key in ('geometry','source','contact','layers','models','box','projection','code','inputs'):
        checked(a[key]==d['source'][key],'Independent releases '+key)
    # The receipt maps layer paths to digests and loses their application order.
    # Recheck the original ordered capture against the destination at install time.
    survey=read(base/'scene/capture.json')
    checked(survey['source']==a['source']==atlas['source'],'Changed atlas source')
    checked(survey['layers']==atlas['layers'],'Changed layer order or content')
    checked(survey.get('navigation')==(atlas.get('navigation') or {}).get('sha256'),'Changed navigation')
    for key in ('geometry','contact'):
        checked(a[key]==atlas[key]['sha256'],'Changed terrain '+key)
    checked(a['layers']=={r['path']:r['sha256']for r in atlas['layers']},'Changed layers')
    for k,h in a['models'].items():
        checked(re.fullmatch('[a-zA-Z0-9._-]+',k) and digest((target/'public/models'/(k+'.glb.gz')).read_bytes())==h,'Changed model '+k)
    edits={assets/'overflight.bin.gz':verify(base/'overflight.bin.gz',a,a['geometry'])}
    known={}
    for file in ['overflight','flight-regions']:
        card=book/(file+'.json')
        if not card.exists():continue
        data=read(card)
        if file=='overflight':known[assets/'overflight.bin.gz']=data['sha256']
        else:
            for r in data['tiles']:known[assets/'flight'/r['file']]=r['sha256']
    ids=set()
    for r in d['tiles']:
        f=r['file']
        checked(re.fullmatch(r'sector--?\d+--?\d+\.bin\.gz',f) and not ids.intersection(r['places']),'Bad sector '+f)
        ids.update(r['places'])
        k=assets/'flight'/f
        checked(k not in edits,'Duplicate sector '+f)
        edits[k]=verify(detail/f,r,a['geometry'])
    anchors=[v['id'] for v in read(base/'fixed.json')['points']]
    checked(len(anchors)==len(ids) and ids==set(anchors),'Missing or repeated transfer destinations')
    for p in edits:
        if p.exists():checked(digest(p.read_bytes())in (known.get(p),digest(edits[p])),'Untracked edit '+str(p))
    edits[book/'overflight.json']=(base/'overflight.json').read_bytes()
    edits[book/'flight-regions.json']=(detail/'regions.json').read_bytes()
    for p,v in edits.items():
        p.parent.mkdir(exist_ok=True,parents=True)
        if not p.exists()or p.read_bytes()!=v:
            temp=p.with_suffix(p.suffix+'.part')
            checked(not temp.exists(),'Interrupted write '+str(temp))
            temp.write_bytes(v);temp.replace(p)
    print(len(d['tiles']),'sectors,',len(ids),'anchors,',sum(r['bytes']for r in d['tiles']),'bytes')
    for p in known.keys()-edits.keys():print('Inspect retired sector:',p)

if __name__=='__main__':
    p=argparse.ArgumentParser()
    for key in ('base','detail','target'):p.add_argument(key,type=Path)
    a=p.parse_args()
    install(a.base,a.detail,a.target)
