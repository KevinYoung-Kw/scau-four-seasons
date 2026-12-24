# SPDX-License-Identifier: MIT
"""Strict, read-only GLB reader and compact, provenance-preserving gate batches."""
from collections import defaultdict
from pathlib import Path
import gzip
import json
import struct
import sys

import numpy as np
from scipy.spatial.transform import Rotation
from scipy.spatial import cKDTree
from shapely import Polygon, union_all, constrained_delaunay_triangles

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent/'huashan'))
from rebase import compact, digest, unpack, zipped
from stage import checked

PIN = json.loads((HERE/'pins.json').read_bytes())
ORIGIN = np.array([971.5258, -6.7142, 683.2775])
BOOK = Path('content/authoring/districts')
MODEL = Path('public/models')
RETAIN = {*range(4,20),23,24,25,26,33,*range(38,44),*range(47,52),99,106,*range(112,128),137,138,139,140,143,144}


def read(path, base=False):
    key = path.name
    return checked(path.read_bytes(), PIN['baseline' if base else 'exports'][key])


class GLB:
    def __init__(self, data):
        end = 20+int.from_bytes(data[12:16],'little')
        gl = self.gl = json.loads(data[20:end])
        self.buf = memoryview(data)[end+8:]
        if (data[:8]!=b'glTF\x02\0\0\0' or gl['buffers']!=[dict(byteLength=len(self.buf))]
                or any('uri' in row for row in gl.get('images',[]))):
            raise ValueError('Expected signed self-contained glTF2')

    def array(self, index):
        a = self.gl['accessors'][index]
        v = self.gl['bufferViews'][a['bufferView']]
        dtype = np.dtype({5126:'<f4',5123:'<u2',5125:'<u4',5121:'u1',5120:'i1'}[a['componentType']])
        width = dict(VEC2=2,VEC3=3,VEC4=4,SCALAR=1)[a['type']]
        start = v.get('byteOffset',0)+a.get('byteOffset',0)
        return np.ndarray((a['count'],width),dtype,buffer=self.buf,offset=start,
                          strides=(v.get('byteStride',dtype.itemsize*width),dtype.itemsize))

    def nodes(self):
        def visit(i,parent):
            n = self.gl['nodes'][i]
            m = np.eye(4)
            m[:3,:3] = Rotation.from_quat(n.get('rotation',[0,0,0,1])).as_matrix()*n.get('scale',[1,1,1])
            m[:3,3] = n.get('translation',[0,0,0])
            assert 'matrix' not in n and 'skin' not in n
            transform = parent@m
            if 'mesh' in n:
                # Blender XY, z up. The campus GLB conversion is applied last.
                yield n['name'],transform[[0,2,1]]*np.array([1,-1,1])[:,None],self.gl['meshes'][n['mesh']]['primitives']
            for j in n.get('children',[]):
                yield from visit(j,transform)
        for root in self.gl['scenes'][0]['nodes']:
            yield from visit(root,np.eye(4))

    def mesh(self,m,prim):
        xyz = self.array(prim['attributes']['POSITION'])@m[:,:3].T+m[:,3]
        n = self.array(prim['attributes']['NORMAL'])@np.linalg.inv(m[:,:3])
        ix = self.array(prim['indices']).reshape(-1,3)
        if np.linalg.det(m[:,:3])<0:
            ix = ix[:,::-1]
        return xyz,n,ix,self.gl['materials'][prim['material']]


def signature(triangles):
    return np.column_stack((triangles.min(1),triangles.max(1),triangles.mean(1)))


class Archive:
    def __init__(self,site,asset,origin):
        self.site,self.asset,self.origin = site,asset,origin
        self.buf = bytearray()
        self.gl = dict(asset=dict(version='2.0',generator='Wushan | Gate assembly',
            copyright='FeiYi-od / PR 27; glyphs Source Han Sans; map data © OpenStreetMap contributors'),
            extensionsUsed=['KHR_mesh_quantization'],extensionsRequired=['KHR_mesh_quantization'],
            scene=0,scenes=[dict(nodes=[])],nodes=[],meshes=[],materials=[],accessors=[],bufferViews=[])
        self.batches = defaultdict(list)
        self.receipts=PIN['exports']
        self.prior={}
        self.revision='32' if asset=='huijinggate' else '27'
        if self.revision=='32':
            self.gl['asset']['copyright']=self.gl['asset']['copyright'].replace('PR 27','PR 27 + 32')
        self.page = dict(schema=1,id=site,objects=[],materials=[])

    def view(self,blob,**params):
        views = self.gl['bufferViews']
        views.append(dict(buffer=0,byteOffset=len(self.buf),byteLength=len(blob),**params))
        self.buf.extend(blob)
        self.buf.extend(bytes(-len(self.buf)%4))
        return len(views)-1

    def field(self,arr,kind,**params):
        attrs = self.gl['accessors']
        dtype = {np.dtype(d):k for k,d in [(5120,'i1'),(5121,'u1'),(5123,'<u2'),(5125,'<u4'),(5126,'<f4')]}
        assert np.isfinite(arr).all()
        if kind=='SCALAR':
            arr = arr.reshape(-1,1)
        stride = arr.shape[1]*arr.itemsize
        layout = {}
        if kind!='SCALAR' and stride%4:
            stride += -stride%4
            arr = np.pad(arr,((0,0),(0,stride//arr.itemsize-arr.shape[1])))
            layout = dict(byteStride=stride)
        attrs.append(dict(type=kind,componentType=dtype[arr.dtype],count=len(arr),
                          bufferView=self.view(arr.tobytes(),**layout),**params))
        return len(attrs)-1

    def batch(self,name,attributes,indices,material,offset,extras):
        gl = self.gl
        ix = self.field(indices.astype('<u2' if indices.max()<65535 else '<u4'),'SCALAR')
        gl['scenes'][0]['nodes'].append(len(gl['nodes']))
        gl['nodes'].append(dict(mesh=len(gl['meshes']),name=name,extras=extras,translation=list(offset)))
        gl['meshes'].append(dict(primitives=[dict(attributes=attributes,indices=ix,material=material)]))

    def apron(self,xyz,ix,key):
        # One 63.27 m² socket under the old, wider booth. Triangulate
        # only this interior ring and reuse its ORIGINAL high edge vertices
        # (positions, texture coordinates and colour). Other rings are pits.
        mask = union_all([Polygon(t[:,[0,2]].round(4)) for t in xyz[ix]])
        slot, = [Polygon(r) for r in mask.interiors if 63.26<Polygon(r).area<63.28]
        triangulated = constrained_delaunay_triangles(slot)
        top = {}
        for i in ix.ravel():
            p = tuple(xyz[i,[0,2]].round(4))
            if p not in top or xyz[top[p],1]<xyz[i,1]:
                top[p] = i
        fill = np.asarray([[top[v] for v in list(t.exterior.coords)[:3]]
                           for t in triangulated.geoms])
        points = xyz[fill]
        wrong = np.cross(points[:,1]-points[:,0],points[:,2]-points[:,0])[:,1]<0
        fill[wrong] = fill[wrong,::-1]
        self.fill = xyz[fill]
        part = dict(id=self.site+'.apron',name='东门广场 · 原门房接缝砖',role='floor',mesh='东门广场',
                    source='scripts/inspection/gates/geometry.py',sha256=digest(Path(__file__).read_bytes()),
                    parent=key,draw=[],bounds=[self.fill.min((0,1)).tolist(),self.fill.max((0,1)).tolist()],
                    triangles=len(fill))
        self.page['objects'].append(part)
        return fill,part

    def plaza(self,base):
        """Preserve the in-game plaza's actual texture, ids, UVs and source references.
        Compact before export. Neither draw nor keep the obsolete booth in vertex buffers."""
        glb = GLB(gzip.decompress(read(base/MODEL/'huijinggate.glb.gz',True)))
        old = glb.gl
        page = json.loads(gzip.decompress(read(base/BOOK/(self.site+'.json.gz'),True)))
        self.page['materials'] = page['materials']
        self.plaza_sha = page['sha256']
        ids = {o['id']:i for i,o in enumerate(page['objects'])}
        objects = {o['id']:o for i,o in enumerate(page['objects']) if i in RETAIN}
        for o in objects.values():
            o.update(sha256=self.plaza_sha,draw=[])
        self.page['objects'].extend(objects.values())
        for key in ('textures','samplers','materials','images'):
            if key in old:
                self.gl[key] = old[key]
        for image in self.gl['images']:
            v = old['bufferViews'][image['bufferView']]
            start = v.get('byteOffset',0)
            image['bufferView'] = self.view(glb.buf[start:start+v['byteLength']])
        faces,labels = [],[]
        for node in old['nodes']:
            a = old['meshes'][node['mesh']]['primitives'][0]
            pos = glb.array(a['attributes']['POSITION'])+node['translation']+self.origin
            ix = glb.array(a['indices']).reshape(-1,3)
            keep,spans,n = [],[],0
            for start,count,key in node['extras']['sourceSpans']:
                chosen = ix[start:start+count]
                faces.append(pos[chosen])
                labels.extend([ids[key] in RETAIN]*count)
                if key not in objects:
                    continue
                objects[key]['draw'].append(dict(node=node['name'],firstFace=n,faces=count))
                spans.append([n,count,key])
                keep.append(chosen)
                n += count
                if ids[key]==112:
                    fill,part = self.apron(pos,chosen,key)
                    part['draw'].append(dict(node=node['name'],firstFace=n,faces=len(fill)))
                    spans.append([n,len(fill),part['id']])
                    keep.append(fill)
                    n += len(fill)
            if not keep:
                continue
            vertices,idx = np.unique(np.concatenate(keep).ravel(),return_inverse=True)
            fields = {}
            for key,accessor in a['attributes'].items():
                arr = glb.array(accessor)[vertices]
                info = old['accessors'][accessor]
                kwargs = dict(normalized=True) if info.get('normalized') else {}
                if key=='POSITION':
                    kwargs.update(min=arr.min(0).tolist(),max=arr.max(0).tolist())
                fields[key] = self.field(arr,info['type'],**kwargs)
            self.batch(node['name'],fields,idx,a['material'],node['translation'],
                       dict(siteZone=node['extras']['siteZone'],sourceSpans=spans))
        assert all(sum(part['faces'] for part in o['draw'])==o['triangles'] for o in objects.values())
        # The collider is a cm-quantized subset of the ORIGINAL mesh, sometimes
        # with reversed winding. Identify faces in geometry space, never by a
        # rectangular cut which would remove the underlying paving.
        return cKDTree(signature(np.concatenate(faces))),np.asarray(labels)

    def add(self,source,name,role,mesh,p,n,ix,mat,style='solid'):
        pbr = mat.get('pbrMetallicRoughness',{})
        matname = mat['name']
        rgb = pbr.get('baseColorFactor',[1]*4)[:3]
        if style=='solid':
            if matname.startswith('glass_e_pane'):
                style = 'pane'
            elif pbr.get('metallicFactor',1)>.4:
                style = 'metal'
            elif pbr.get('roughnessFactor',1)<.48:
                style = 'satin'
        objid = (self.site+'.p32.'+mesh if self.revision=='32' else self.site+'.p27.'+str(len(self.page['objects'])))
        if self.revision=='57':
            # Preserve a source ID when its Blender part survived the revision.
            objid = self.prior.get(mesh, self.site+'.p57.'+mesh)
        palette = self.page['materials']
        if matname not in palette:
            palette.append(matname)
        lo,hi = p.min(0),p.max(0)
        origin = 'FeiYi-od / '+source
        sha = self.receipts.get(source)
        if not sha:
            origin = 'scripts/inspection/gates/'+source
            sha = digest((HERE/source).read_bytes())
        obj = dict(id=objid,name=name,role=role,mesh=mesh,source=origin,sha256=sha,
                   collection=source,materials=[palette.index(matname)],triangles=len(ix),draw=[],
                   bounds=[lo.tolist(),hi.tolist()])
        self.page['objects'].append(obj)
        self.batches[style].append((obj,p,n,ix,np.broadcast_to(rgb,(len(p),3))))

    def finish(self,site):
        for style,items in self.batches.items():
            name = self.asset+'.pr'+self.revision+'.'+style
            n,f = 0,0
            faces,spans = [],[]
            for obj,p,_,ix,_ in items:
                obj['draw'].append(dict(node=name,firstFace=f,faces=len(ix)))
                spans.append([f,len(ix),obj['id']])
                faces.append(ix.astype('i4')+n)
                n += len(p)
                f += len(ix)
            pos,normal,rgb = [np.concatenate([a[i] for a in items]) for i in (1,2,4)]
            offset = (pos.min(0)+pos.max(0))*.5
            xyz = (pos-offset).astype('<f4')
            normal /= np.maximum(1e-9,np.linalg.norm(normal,axis=1)[:,None])
            # Share only byte-identical vertices after attribute packing.
            # Retain first-use order, hard edges, lettering and face numbers.
            snorm = np.rint(normal*127).astype('i1')
            color = np.rint(rgb.clip(0,1)*65535).astype('<u2')
            table = np.column_stack([np.ascontiguousarray(a).view('u1') for a in [xyz,snorm,color]])
            _,first,remap = np.unique(table.view('V'+str(table.shape[1])).ravel(),
                                      return_index=True,return_inverse=True)
            order = np.argsort(first)
            use = first[order]
            indices = np.argsort(order)[remap][np.concatenate(faces)]
            fields = dict(POSITION=self.field(xyz[use],'VEC3',min=xyz.min(0).tolist(),max=xyz.max(0).tolist()),
                          NORMAL=self.field(snorm[use],'VEC3',normalized=True),
                          COLOR_0=self.field(color[use],'VEC3',normalized=True))
            pbr = dict(roughnessFactor=dict(metal=.48,pane=.22,satin=.4).get(style,.84),
                       metallicFactor=.51 if style=='metal' else 0)
            mat = dict(name='PR'+self.revision+' '+style,pbrMetallicRoughness=pbr,doubleSided=True)
            if style=='pane':
                mat['alphaMode']='BLEND'
                pbr['baseColorFactor']=[1,1,1,.34]
            self.gl['materials'].append(mat)
            self.batch(name,fields,indices,len(self.gl['materials'])-1,offset-self.origin,
                       dict(siteZone='shell',sourceSpans=spans))
        self.gl['buffers'] = [dict(byteLength=len(self.buf))]
        doc = compact(self.gl)
        doc += b' '*(-len(doc)%4)
        raw = (struct.pack('<4sIII4s',b'glTF',2,28+len(doc)+len(self.buf),len(doc),b'JSON')+doc+
               struct.pack('<I4s',len(self.buf),b'BIN\0')+self.buf)
        blob = gzip.compress(raw,compresslevel=7,mtime=0)
        objects = self.page['objects']
        receipts = sorted({(o['source'],o['sha256'])for o in objects})
        self.page.update(glbSHA256=digest(blob),sha256=digest(compact(receipts)))
        book = gzip.compress(compact(self.page),compresslevel=8,mtime=0)
        bounds = np.asarray([obj['bounds']for obj in objects])
        site.update(objects=len(objects),bytes=len(book),digest=digest(book),glbSHA256=digest(blob),
                    sha256=self.page['sha256'],bounds=[bounds[:,0].min(0).tolist(),bounds[:,1].max(0).tolist()])
        print(self.asset,len(objects),'objects',len(self.gl['nodes']),'draws',
              sum(o['triangles']for o in objects),'faces',len(blob),'bytes')
        return {MODEL/(self.asset+'.glb.gz'):blob,BOOK/(self.site+'.json.gz'):book}
