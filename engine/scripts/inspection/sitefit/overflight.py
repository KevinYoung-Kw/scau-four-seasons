# SPDX-License-Identifier: MIT
"""Bake an unlabelled aerial colour and depth pair from a released map.
Input: survey.ts fixed.json and capture.ts scene/ from the SAME build.
No aerial photography, UI screenshots or separate decorative campus.
"""
import argparse
import ctypes as ct
import gzip
import hashlib
import json
import os
import platform
import struct
import subprocess
from io import BytesIO
from pathlib import Path

import numpy as np
from fixed import Model, read, require
from flight_inputs import capture_inputs, check_bake, intermediate, raster_code
from grade_models import apply_grade, mounted_grades
from PIL import Image, features
from section import VISIBLE

FACE=np.dtype([('p','<f4',(3,3)),('ink','u1',4)])
PIXEL=np.dtype([('h','<f4'),('ink','u1',4)])
def pointer(a):
    require(a.flags.c_contiguous,'Non-contiguous raster')
    return ct.c_void_p(a.ctypes.data)
def codec(image,format,**options):
    f=BytesIO();image.save(f,format,**options);return f.getvalue()

class Plate:
    def __init__(self,survey,job,scale,detail=False,window=None):
        self.scale=scale
        cap=read(survey/'capture.json');h=self.h=cap['frame']
        x,z=h['x'],h['z']
        self.window=window
        self.layers=cap.get('layers',[])
        self.grades=None
        frame=[x,z,x+h['width'],z+h['height']]
        stride,rows=round(h['width']*scale),round(h['height']*scale)
        left=top=0
        w,hgt=stride,rows
        if window is not None:
            require(detail and cap.get('trialProjection') and not cap.get('projection') and
                    list(window)==cap['rect'] and scale==8,'Need a matching trial capture')
            x0,z0,x1,z1=window
            require(all(type(v) is int for v in window) and x<=x0<x1<=frame[2] and z<=z0<z1<=frame[3],
                    'Bad trial bounds')
            left,top=(x0-x)*scale,(z0-z)*scale
            w,hgt=(x1-x0)*scale,(z1-z0)*scale
            projection=cap['trialProjection']
        else:
            require(cap['rect']==frame and cap.get('projection'),'Capture the complete campus')
            projection=cap['projection']
        self.width,self.height=w,hgt
        limit=26200 if detail else 4096
        require(0<w<=stride<=limit and 0<hgt<=rows<=limit,'Invalid frame')
        binary=job/'raster.so'
        subprocess.run([os.environ.get('CXX','c++'),'-O3','-std=c++17','-fPIC',
            '-dynamiclib' if platform.system()=='Darwin' else '-shared',str(Path(__file__).with_suffix('.cpp')),'-o',str(binary)],check=True)
        self.lib=ct.CDLL(str(binary.resolve()))
        shape=(hgt,w)
        buf=self.buf=np.memmap(job/'world.field',mode='w+',dtype=PIXEL,shape=shape) if detail else np.empty(shape,dtype=PIXEL)
        self.spec=(w,hgt,ct.c_float(x),ct.c_float(z),ct.c_float(scale),pointer(buf),left,top,stride,rows)
        for fn in [self.lib.substrate,self.lib.place,self.lib.canopies,self.lib.develop]:fn.restype=None
        # A sentinel marks the signed survey as the very last fallback.
        # Authored cuttings can be well below even a filtered ground grid.
        raw=np.fromfile(survey/'survey.i16','<i2').reshape(h['rows'],h['cols'])
        require(h['cell']==2 and h['cols']==h['width']//2+1 and h['rows']==h['height']//2+1,'Unsupported survey grid')
        wet=np.unpackbits(np.fromfile(survey/'water.u8',np.uint8),bitorder='little')[:raw.size].reshape(raw.shape)
        self.lib.substrate(w,hgt,ct.c_float(scale),pointer(buf),left,top,h['cols'],h['rows'],pointer(raw),pointer(wet))
        faces=np.memmap(survey/'visible.bin',dtype=VISIBLE,mode='r')
        self.total=0
        for i in range(0,len(faces),160000):
            f=faces[i:i+160000]
            # The stream bands include facade details and ground surfaces.
            # Depth resolves real roofs and terraces at different heights.
            self.draw(f['p'],f['ink'])
        fronts=(survey/'fronts.bin').read_bytes()
        plants=(survey/'plantings.f32').read_bytes()
        for name,data in [('fronts',fronts),('plantings',plants)]:
            require(hashlib.sha256(data).hexdigest()==projection[name],'Changed transfer sample '+name)
        aprons=np.frombuffer(fronts,dtype=FACE)
        self.draw(aprons['p'],aprons['ink'])
        self.trees=np.concatenate((np.fromfile(survey/'forest.f32','<f4'),np.frombuffer(plants,'<f4'))).reshape(-1,6)
        require(len(self.trees)==cap['treeCount'],'Missing tree placements')
    def draw(self,tri,ink,uv=None,texture=None):
        if len(tri)==0:return
        rows=np.empty(len(tri),dtype=FACE)
        rows['p']=tri;rows['ink']=ink
        n=len(rows)
        if uv is None:self.lib.place(*self.spec,n,pointer(rows),None,0,0,None)
        else:
            require(uv.shape==(n,3,2) and uv.dtype=='<f4' and texture.shape[-1]==4,'Invalid GLB texture')
            self.lib.place(*self.spec,n,pointer(rows),pointer(uv),texture.shape[1],texture.shape[0],pointer(texture))
        self.total+=len(tri)
    def include(self,m):
        if self.grades is None:self.grades=mounted_grades(self.layers,m.root)
        edits=self.grades.get(m.key,{})
        seen=set()
        textures={}
        for part in m.parts():
            key=part.node.get('name')
            if key in edits:
                require(key not in seen,'Ambiguous graded primitive '+key)
                apply_grade(part,edits[key],m.row['sha256'])
                seen.add(key)
            lo,hi=part.boxes
            size=hi-lo
            eligible=(size[:,0]*size[:,2]>.052)&(size.max(1)>.24)
            if self.window is not None:
                x,z,r,b=self.window
                eligible&=(hi[:,0]>=x-.01)&(hi[:,2]>=z-.01)&(lo[:,0]<=r+.01)&(lo[:,2]<=b+.01)
            pick=np.flatnonzero(eligible)
            if not len(pick):continue
            verts=part.local.astype('f4')
            faces=part.index
            ink=np.empty((len(faces),4),dtype='u1');ink[:,3]=249
            colour=part.material.get('pbrMetallicRoughness',{}).get('baseColorFactor',[1,1,1,1])[:3]
            if 'COLOR_0'in part.prim['attributes']:
                key=part.attrib('COLOR_0')[:,:3]
                colour=np.asarray(colour)*np.asarray(key[faces[:,0]],dtype='f4')
            st=tex=None
            if part.albedo is not None and 'TEXCOORD_0' in part.prim['attributes']:
                slot=m.g['textures'][part.albedo].get('source')
                if slot is not None:
                    if slot not in textures:
                        view=m.g['bufferViews'][m.g['images'][slot]['bufferView']]
                        k=view.get('byteOffset',0)
                        with Image.open(BytesIO(m.buffer[k:k+view['byteLength']])) as image:
                            textures[slot]=np.asarray(image.convert('RGBA'))
                    tex=textures[slot]
                    st=part.attrib('TEXCOORD_0')[faces].astype('f4')
            ink[:,:3]=np.rint(np.clip(colour,0,1)**(1/2.2)*255)
            A,b=part.matrix
            batch=max(1,112000//len(faces))
            for k in range(0,len(pick),batch):
                ix=pick[k:k+batch]
                v=verts@A[ix].astype('f4').transpose(0,2,1)+b[ix,None,:].astype('f4')
                p=v[:,faces,:].reshape(-1,3,3)
                self.draw(p,np.tile(ink,(len(ix),1)),np.tile(st,(len(ix),1,1)) if st is not None else None,tex)
        require(seen==set(edits),'Missing graded mesh '+m.key)
    def finish(self,job):
        self.lib.canopies(*self.spec,len(self.trees),pointer(self.trees))
        rgb=np.empty((self.height,self.width,3),dtype='u1')
        depth=np.empty((self.height,self.width),dtype='u1')
        self.lib.develop(self.width,self.height,ct.c_float(self.scale),pointer(self.buf),pointer(rgb),pointer(depth))
        image=Image.fromarray(rgb)
        h=Image.fromarray(depth)
        image.save(job/'aerial.png')
        h.save(job/'height.png')
        return image,h

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('job',type=Path)
    p.add_argument('--scale',default=1.25,type=float)
    p.add_argument('--root',type=Path,default=Path('.'))
    p.add_argument('--reuse',action='store_true')
    args=p.parse_args();job=args.job;survey=job/'scene'
    assets=read(job/'fixed.json')
    meta=read(survey/'capture.json')
    source=read(args.root/'content/campus/atlas.json')
    for key in ['contact','geometry','navigation']:
        require(source[key]['sha256']==meta[key],'Capture changed '+key)
    require(meta.get('projection') and source['layers']==meta['layers'],'Repeat a complete, rendered survey')
    require(assets['geometry']==meta['geometry'] and assets['contact']==meta['contact'],'Asset survey does not match WSP')
    require(assets['source']==meta['source'],'Mismatched source release')
    signature = {
        'schema': 1, 'projection': meta['projection'], 'geometry': meta['geometry'],
        'contact': meta['contact'], 'source': meta['source'], 'box': meta['rect'], 'scale': args.scale,
        'layers': {r['path']: r['sha256'] for r in meta['layers']},
        'models': {r['asset']: r['sha256'] for r in assets['files']},
        'code': raster_code(), 'inputs': capture_inputs(job),
    }
    if args.reuse:
        stamp=job/'plate-source.json'
        require(stamp.exists(), 'Missing aerial plate receipt')
        check_bake(read(stamp),signature,job,detail=False)
        rgb=Image.open(job/'aerial.png');depth=Image.open(job/'height.png')
    else:
        plate=Plate(survey,job,args.scale)
        print('Base faces',plate.total,flush=True)
        for row in assets['files']:
            plate.include(Model(row,args.root))
        print('Submitted faces',plate.total,'Trees',len(plate.trees),flush=True)
        rgb,depth=plate.finish(job)
        stamp = {**signature, 'intermediate': intermediate(job,detail=False)}
        (job/'plate-source.json').write_text(json.dumps(stamp,indent=2)+'\n')
    def block(image,quality):
        if features.check('webp'):return codec(image,'WEBP',quality=quality,method=3),'image/webp'
        return codec(image,'JPEG',quality=quality),'image/jpeg'
    colour,mime=block(rgb,83)
    altitude=codec(depth.resize((rgb.width//2,rgb.height//2),Image.Resampling.BILINEAR),'PNG',compress_level=6)
    head = {
        'schema': 1, 'geometry': meta['geometry'], 'box': meta['rect'], 'mime': mime,
        'models': len(assets['files']), 'trees': meta['treeCount'], 'width': rgb.width, 'height': rgb.height,
        'albedo': len(colour), 'heightBytes': len(altitude),
    }
    require(rgb.size==depth.size and rgb.width%2==0 and rgb.height%2==0,'Expected matching even dimensions')
    raw=json.dumps(head,separators=(',',':')).encode()
    payload=gzip.compress(struct.pack('<I',len(raw))+raw+colour+altitude,mtime=0)
    (job/'overflight.bin.gz').write_bytes(payload)
    receipt=dict(**signature,sha256=hashlib.sha256(payload).hexdigest(),bytes=len(payload),width=rgb.width,height=rgb.height)
    (job/'overflight.json').write_text(json.dumps(receipt,indent=2,sort_keys=True)+'\n')
    print(head['box'],head['albedo'],head['heightBytes'],len(payload),hashlib.sha256(payload).hexdigest())

if __name__=='__main__':main()
