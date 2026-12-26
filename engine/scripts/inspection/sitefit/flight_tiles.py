# SPDX-License-Identifier: MIT
"""Group nearby places, crop their shared live geometry and compress independently."""
import numpy as np
from flight_detail import signature
from flight_inputs import check_bake
from overflight import read,require,PIXEL,pointer,codec
import sys,gzip,struct,json,ctypes as ct,hashlib,argparse
from pathlib import Path
from io import BytesIO
from PIL import Image,features

def groups(points,margin=102,radius=79):
    # Deterministic even when two contributors reorder the place directory.
    entries=sorted((p['id'],p['p'][0],p['p'][2]) for p in points)
    while entries:
        a=np.array([v[1:] for v in entries])
        d=np.max(abs(a[:,None]-a[None,:]),axis=2)
        owner=np.argmax(np.sum(d<=radius,axis=1))
        pick=d[owner]<=radius
        lo=np.floor((a[pick].min(axis=0)-margin)/4).astype(int)*4
        hi=np.ceil((a[pick].max(axis=0)+margin)/4).astype(int)*4
        yield [*lo.tolist(),*hi.tolist()],[r[0] for r,i in zip(entries,pick) if i]
        entries=[r for r,i in zip(entries,pick) if not i]

def unchanged(path,receipt,header,colour,altitude):
    """Keep exact signed bytes when only the PNG/gzip encoder changed.

    Reuse requires the same frame, geometry, encoded colour and every
    decoded 8-bit height. A name, timestamp or site match is insufficient.
    """
    raw=path.read_bytes()
    require(len(raw)==receipt['bytes'] and hashlib.sha256(raw).hexdigest()==receipt['sha256'],
            'Changed installed sector '+path.name)
    data=gzip.decompress(raw)
    n=int.from_bytes(data[:4],'little')
    require(0<n<=4096,'Bad installed sector header')
    prev=json.loads(data[4:4+n])
    require(isinstance(prev,dict) and type(prev.get('heightBytes')) is int and prev['heightBytes']>0,
            'Bad installed height payload')
    if prev!={**header,'heightBytes':prev['heightBytes']} or prev['box']!=receipt['box']:
        return None
    split=4+n+len(colour)
    require(split+prev['heightBytes']==len(data),'Truncated installed sector')
    if data[4+n:split]!=colour:
        return None
    if data[split:]!=altitude:
        with Image.open(BytesIO(data[split:])) as a, Image.open(BytesIO(altitude)) as b:
            if a.format!='PNG' or b.format!='PNG' or a.mode!='L' or b.mode!='L' or a.size!=b.size or a.tobytes()!=b.tobytes():
                return None
    return raw


def tile(lib,patch,rect,scale,geometry):
    h,w=patch.shape
    rgb=np.empty((h,w,3),'u1');depth=np.empty((h,w),'u1')
    lib.develop(w,h,ct.c_float(scale),pointer(patch),pointer(rgb),pointer(depth))
    require(features.check('webp'),'Pillow must include WebP')
    # Colour and height are independently filtered. Resolve shade in
    # the browser, keeping daylight / rain settings free to change.
    colour=codec(Image.fromarray(rgb),'WEBP',quality=81,method=4)
    altitude=codec(Image.fromarray(depth).resize((w//4,h//4),Image.Resampling.BILINEAR),'PNG',compress_level=5)
    head=dict(schema=1,geometry=geometry,box=rect,width=w,height=h,albedo=len(colour),
        mime='image/webp',heightBytes=len(altitude),step=4)
    return head,colour,altitude


def bake(base,job,root,out,only=(),reuse=False):
    card = signature(base,root)
    check_bake(read(job/'signature.json'),card,job,detail=True)
    x,z,end,last=card['box'];scale=card['scale']
    field=np.memmap(job/'world.field',mode='r',dtype=PIXEL,shape=((last-z)*scale,(end-x)*scale))
    lib=ct.CDLL(str((job/'raster.so').resolve()))
    lib.develop.restype=None
    book=read(base/'fixed.json')
    missing=set(only)-{p['id'] for p in book['points']}
    require(not missing,'Unknown place(s) '+', '.join(sorted(missing)))
    out.mkdir(exist_ok=True,parents=True)
    listing=[]
    prior={}
    reused=0
    if reuse:
        previous=read(root/'content/authoring/flight-regions.json')
        prior={r['file']:r for r in previous['tiles']}
        require(previous['schema']==1 and len(prior)==len(previous['tiles']),'Invalid sector directory')
    for rect,keys in groups(book['points']):
        if only and not set(only).intersection(keys):continue
        x0,z0,x1,z1=rect
        require(x<=x0<x1<=end and z<=z0<z1<=last,'Edge place outside the complete survey')
        patch=np.ascontiguousarray(field[(z0-z)*scale:(z1-z)*scale,(x0-x)*scale:(x1-x)*scale])
        head,colour,altitude=tile(lib,patch,rect,scale,card['geometry'])
        h,w=patch.shape
        raw=json.dumps(head,separators=(',',':')).encode()
        payload=gzip.compress(struct.pack('<I',len(raw))+raw+colour+altitude,mtime=0)
        file='sector-'+str(x0)+'-'+str(z0)+'.bin.gz'
        if file in prior:
            saved=unchanged(root/'public/campus/flight'/file,prior[file],head,colour,altitude)
            if saved is not None:
                reused+=1
                payload=saved
        name=hashlib.sha256(payload).hexdigest()
        if only:(out/(file+'.webp')).write_bytes(colour)
        (out/file).write_bytes(payload)
        listing.append(dict(file=file,box=rect,places=keys,bytes=len(payload),sha256=name))
        print(len(listing),keys[0],w,h,len(colour),len(altitude),flush=True)
    (out/'regions.json').write_text(json.dumps(dict(schema=1,source=card,tiles=listing),indent=2,sort_keys=True)+'\n')
    if reuse:print('Reusable installed sectors',reused,'of',len(listing))
    print('Regions / places / bytes',len(listing),sum(len(i['places'])for i in listing),sum(i['bytes']for i in listing))

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('base',type=Path)
    p.add_argument('job',type=Path)
    p.add_argument('out',type=Path)
    p.add_argument('--root',type=Path,default=Path('.'))
    p.add_argument('--only',nargs='+',default=[])
    p.add_argument('--reuse-unchanged',action='store_true',help='Preserve identical installed colour and height tiles')
    a=p.parse_args()
    bake(a.base,a.job,a.root,a.out,a.only,a.reuse_unchanged)
