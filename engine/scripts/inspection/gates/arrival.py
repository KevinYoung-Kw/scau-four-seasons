# SPDX-License-Identifier: MIT
"""Integrate PR 57 on the *public* pre-update campus. Source exports stay independent."""
import argparse
import gzip
import json
from pathlib import Path
import sys

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent)]

from install import BOOK, E_ID, EAST, INDEX, ORIGIN, TAISHAN, append, pretty
from geometry import Archive, GLB, MODEL
from fit import Frame, east
from rebase import ATLAS, PUBLIC, digest, put, ref, unpack, zipped
from gzip_stamp import pinned
from forecourt import Yard, sample

PINS = json.loads((HERE/'arrival.json').read_bytes())
MESH = MODEL/'huijinggate.glb.gz'
PAGE = BOOK/(E_ID+'.json.gz')


def source(path, group='exports'):
    raw = path.read_bytes()
    if digest(raw) != PINS[group][path.name]:
        raise ValueError('Check the source receipt for '+path.name)
    return raw


def open_throat(node, old, idx, pos, frame, west):
    """Slide two whole granite bollards, including their decorative rings,
    to flank the entrance. Preserve every vertex attribute and face ID."""
    spans = node['extras']['sourceSpans']
    shifted=set()
    for start,count,oid in spans:
        obj = next(o for o in old if o['id']==oid)
        if obj['name'] not in ('HJ · 西侧圆石桩刻槽','HJ · 西侧花岗岩圆石桩'):
            continue
        verts = np.unique(idx[start:start+count])
        loc = (pos[verts]-frame.origin)@frame.rotation.T
        for before,after in ((16.3744,14.1),(20.3756,22.6)):
            pick = np.abs(loc[:,1]-before)<.16
            rows = verts[pick]
            if (not len(rows) or shifted.intersection(rows)
                    or np.isin(idx[start:start+count],rows).sum()!=312):
                raise ValueError('Check granite post identity')
            shifted.update(rows)
            delta = sample(west,54,after)-sample(west,54,before)
            pos[rows] += np.array([0.,after-before,delta])@frame.rotation
        obj['bounds'] = [pos[verts].min(0).tolist(),pos[verts].max(0).tolist()]
    return bool(shifted)


def retain(base, archive, frame, survey):
    """Keep the five reviewed TS-011 batches with two displaced posts.
    No pre-open-source checkout or private Blender file is needed."""
    prior = json.loads(gzip.decompress(source(base/PAGE, 'previous')))
    glb = GLB(gzip.decompress(source(base/MESH, 'previous')))
    gl = glb.gl
    assert prior['glbSHA256'] == PINS['previous'][MESH.name]
    archive.revision = '57'
    archive.receipts = PINS['exports']
    archive.gl['asset']['copyright'] = 'FeiYi-od / PR 27 + 32 + 57 / Map © OpenStreetMap contributors'
    archive.prior = {o['mesh']: o['id'] for o in prior['objects'][57:]}
    old = prior['objects'][:57]
    assert old[-1]['id']==E_ID+'.apron' and len(old)==57
    archive.page['objects'] = old
    archive.page['materials'] = prior['materials'][:max(j for o in old for j in o.get('materials',[]))+1]
    for key in ('textures','samplers','images'):
        if key in gl:
            archive.gl[key] = gl[key]
    archive.gl['materials'] = gl['materials'][:6]
    for image in archive.gl.get('images',[]):
        v = gl['bufferViews'][image['bufferView']]
        i = v.get('byteOffset',0)
        image['bufferView'] = archive.view(glb.buf[i:i+v['byteLength']])
    paving = []
    shifted = 0
    west = np.array(survey['west'])/1000
    for node in gl['nodes'][:5]:
        assert '.pr32.' not in node['name']
        prim, = gl['meshes'][node['mesh']]['primitives']
        idx = glb.array(prim['indices']).reshape(-1,3)
        pos = glb.array(prim['attributes']['POSITION'])+node['translation']+ORIGIN
        moved = open_throat(node,old,idx,pos,frame,west)
        shifted += int(moved)
        attr = {}
        for key, i in prim['attributes'].items():
            old_field = gl['accessors'][i]
            cfg = {k: old_field[k] for k in ('min','max','normalized') if k in old_field}
            a = glb.array(i)
            if moved and key=='POSITION':
                a = (pos-node['translation']-ORIGIN).astype(a.dtype)
                cfg.update(min=a.min(0).tolist(),max=a.max(0).tolist())
            attr[key] = archive.field(a,old_field['type'],**cfg)
        archive.batch(node['name'],attr,idx,prim['material'],node['translation'],node['extras'])
        for start, n, key in node['extras']['sourceSpans']:
            item = next(o for o in old if o['id']==key)
            if key == E_ID+'.apron':
                archive.fill = pos[idx[start:start+n]]
            if '广场回纹拼花地砖' in item['name'] or key == E_ID+'.apron':
                paving.append(pos[idx[start:start+n]])
    assert len(archive.fill)==26 and shifted==1
    return np.concatenate(paving)


def contacts(base, frame, yard, sha, bounds):
    """Regenerate just the gate facility, leaving the original plaza and other sites intact."""
    h,b = unpack(gzip.decompress(source(base/PUBLIC/TAISHAN, 'previous')))
    assert h['models']['huijinggate']==PINS['previous'][MESH.name]
    h['models']['huijinggate'] = sha
    a,c = np.asarray(bounds)[:,[0,2]]
    h['regions']['huijinggate'] = np.r_[np.floor(a),np.ceil(c)].astype(int).tolist()
    records,h['pages'] = h['pages'],[]
    packets = []
    begin = 0
    for r in records:
        end = begin+18*r[3]
        if not r[2].startswith('taishan-entry-'):
            h['pages'].append(r)
            packets.append(b[begin:end])
        begin=end
    assert begin==len(b)
    assert h['geometry']==yard.survey['geometry']
    assert not any(v['asset']=='huijinggate' for v in h['placements'])
    h['placements'].append(yard.cut(sha))
    append(h,packets,'entry',frame)
    return pinned(zipped(h,b''.join(packets)))


def surroundings(raw):
    """Guard against losing any parallel edits to the rest of Taishan."""
    h,b = unpack(gzip.decompress(raw))
    del h['models']['huijinggate'],h['regions']['huijinggate']
    h['placements'] = [p for p in h['placements'] if p['asset']!='huijinggate']
    h['supports'] = [key for key in h['supports'] if not key.startswith('taishan-entry-')]
    rows,h['pages'] = h['pages'],[]
    start = 0
    bodies = []
    for row in rows:
        stop = start+row[3]*18
        if not row[2].startswith('taishan-entry-'):
            h['pages'].append(row)
            bodies.append(b[start:stop])
        start=stop
    assert start==len(b)
    return h,digest(b''.join(bodies))


def build(src, base, survey):
    model = Path('../models/wushan_gates')
    if model.exists():
        for name in PINS['sources']:
            source(model/name,'sources')
    data = json.loads(source(src/'East-Gate.json'))
    x,z,angle = EAST
    if data['approx_origin_xy_m']!=[x,-z] or data['rotate_local_z_deg']!=angle:
        raise ValueError('Changed East Gate origin')
    if '06' in data or data['core_triangles']!=148614:
        raise ValueError('Use the unoccupied survey export')
    book = json.loads(INDEX.read_bytes())
    site = next(s for s in book['sites'] if s['id']==E_ID)
    archive = Archive(E_ID,'huijinggate',ORIGIN)
    survey = json.loads(survey.read_bytes())
    frame = Frame(EAST,archive)
    paving = retain(base,archive,frame,survey)
    frame.core(src,source,148614)
    east(frame)
    yard = Yard(frame,paving,survey)
    yard.add(GLB(source(src/'East-Gate.glb')))
    faces = frame.finish()
    faces['floor'] = np.concatenate([faces['floor'],archive.fill])
    site.update(source='FeiYi-od / scau-four-seasons #27 + #32 + #57 @ '+PINS['revision'][:7],
                note='保留 TS-011 广场、石碑和原出发点。更新人行闸与非机动车抬杆，沿校道西侧接入两排实坡停车位。')
    if 'district.huijinggate.parking' not in site['anchors']:
        site['anchors'].append('district.huijinggate.parking')
    out = archive.finish(site)
    assert len({o['id'] for o in archive.page['objects']})==site['objects']
    if site['glbSHA256']!=digest(out[MESH]):
        raise ValueError('Unexpected GLB byte stream')
    out[PUBLIC/TAISHAN] = contacts(base,faces,yard,site['glbSHA256'],site['bounds'])
    out[INDEX] = pretty(book)
    atlas = json.loads(ATLAS.read_bytes())
    old = next(a for a in atlas['layers'] if a['path']==TAISHAN)
    if old['sha256'] not in (PINS['previous']['taishan.bin.gz'],digest(out[PUBLIC/TAISHAN])):
        current = (PUBLIC/TAISHAN).read_bytes()
        if (digest(current)!=old['sha256'] or
                surroundings(current)!=surroundings(source(base/PUBLIC/TAISHAN,'previous'))):
            raise ValueError('Independent Taishan revision')
    old.update(ref(TAISHAN,out[PUBLIC/TAISHAN]))
    out[ATLAS] = json.dumps(atlas,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()+b'\n'
    return out


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ['source','base','survey']:
        parser.add_argument(key,type=Path)
    parser.add_argument('--install',action='store_true')
    args=parser.parse_args()
    for path,data in build(args.source,args.base,args.survey).items():
        if args.install:
            put(path,data)
        elif path.read_bytes()!=data:
            raise SystemExit('Mismatch: '+str(path))
