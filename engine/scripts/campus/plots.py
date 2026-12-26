# SPDX-License-Identifier: MIT
"""Bind inventory IDs only to model footprints with independently counted faces.
Use the same world transform and retired-face filters as the runtime packer.
Building names do not by themselves establish occupancy or indoor access."""
from common import *
from place_names import bind_corridors
from collections import defaultdict,Counter
import shapely as sh

SOURCE_ID='d6991615be2ba2b407329827e34f15ae2f6de513'
# Named views are observations or approaches. A view is not a promise of a door.
VIEWS={
 'ZX-001':['library'],'ZX-003':['library-north'],'ZX-004':['hall'],'ZX-005':['tjb'],
 'LS-003':['no5'],'LS-028':['red'],'NQ-016':['pool'],'NQ-018':['training'],
 'NQ-008':['sixth'],'NQ-009':['yogurt'],'NQ-011':['faculty'],
 'HS-031':['teach1'],'HS-042':['teach2'],'HS-039':['engineering'],
 'SS-001':['market'],'SS-002':['dining'],'TS-007':['cafe'],'TS-019':['ts7'],'TS-025':['ts13'],
 'QN-010':['q34'],'QB-021':['rice']
}
SITE={'613986275':'hs','205503549':'js','317102401':'xy'}
CORE={'built','ground','walls','urban','urban_near','site-base','site-hs','site-js','site-xy','districts'}

def source_file(name):
    return list(csv.DictReader((SOURCE/name).open(encoding='utf-8-sig')))

def prepare():
    shapes=defaultdict(list)
    for key,title,rings,x,y,h in blocks():
        shapes[key].append(sh.Polygon(rings[0],rings[1:]).buffer(0))
    rows=lines('footprints')
    origin=next(p for p in load('base')['pois'] if p['id']==4540665445)
    # The project models a curved hall, but OSM contains only a POI. Use
    # dining.py's exterior for the mesh query and label it a model envelope.
    x,y=1224.20,663.12
    edge=[(x-21.31+48.95*i/16,y-19.212+6.09*(i/16)**2-1.58*i/16) for i in range(17)]
    shapes['node4540665445']=[sh.Polygon(edge+[(x+27.64,y+21.971),(x-21.31,y+21.971)])]
    rows.append({'轮廓编号':'node4540665445','工程标注':origin['name'],'归口 Agent':'qilin_north',
                 '关联情况':'专项','来源':'model-envelope','本轮关联站点':''})
    poses=[sh.union_all(shapes[r['轮廓编号']]) for r in rows]
    return rows,poses

def heights(rows,shapes):
    return np.array([float(r['R74.4相对地坪米'])-DATUM if r.get('R74.4相对地坪米')
        else float(sample(s.centroid.x,-s.centroid.y)) for r,s in zip(rows,shapes)])

def hits(shapes,bases):
    counts=[{} for _ in shapes]
    tree=sh.STRtree([s.buffer(.48,quad_segs=2) for s in shapes])
    def extract(tag,v):
        totals=np.zeros(len(shapes),dtype=np.int64)
        for i in range(0,len(v),80000):
            x,y,z=v[i:i+80000].T
            j,k=tree.query(sh.points(x,-z),predicate='within')
            keep=(y[j]>bases[k]+1.25)&(y[j]<bases[k]+85)
            totals+=np.bincount(k[keep],minlength=len(shapes))
        for k in np.nonzero(totals)[0]:counts[k][tag]=int(totals[k])
    for tag in sorted(CORE|{'streets'}):
        extract(tag,np.fromfile(SURVEY/'rows'/(tag+'.bin'),dtype='<f4').reshape(-1,3))
    # Independent GLB faces that replace the web-archive competition shell.
    facade=[p for name,p in exterior_glb() if name=='facade']
    extract('arena',np.concatenate(facade).mean(1))
    for tag in ['barriers','inside','extras']:
        a=np.load(SURVEY/'contact.npz')[tag].astype('f4')
        extract('contact-'+tag,a.mean(1))
    return counts

def rings(geom):
    return [[[[round(x,3),round(-y,3)] for x,y in list(r.coords)[:-1]]
        for r in [p.exterior,*p.interiors]] for p in sh.get_parts(geom) if p.area>.01]

def main():
    rows,outlines=prepare()
    bases=heights(rows,outlines)
    counts=hits(outlines,bases)
    survey=source_file('buildings.csv')
    refs=defaultdict(list)
    for r in survey:
        key=r['对应轮廓或候选'] or ('node4540665445' if r['编号']=='QB-021' else None)
        if key:refs[key].append(r)
    catalog=json.loads((SOURCE/'locations.json').read_bytes())
    sites=load('districts')['sites']
    plots=[]
    bindings={}
    candidates={}
    for n,(r,shape,base,hit) in enumerate(zip(rows,outlines,bases,counts)):
        key=r['轮廓编号']
        site=SITE.get(key)
        patches=sorted(k for k,v in sites.items() if v.get('pad')==key)
        model=sum(v for k,v in hit.items() if k in CORE or (k=='streets' and key=='node4540665445') or (k=='arena' and key=='1492101744'))
        obstacles=sum(v for k,v in hit.items() if k.startswith('contact-'))
        point=shape.representative_point()
        x,z=point.x,-point.y
        matches=[b for b in refs[key] if b['建模情况'] in ('通用','专项')]
        confirmed=[b['编号'] for b in matches] if model>=4 else []
        name=matches[0]['主体名称'] if matches else r['工程标注'] or '未具名轮廓'
        if site=='hs':name='华山 12、13 栋组团'
        plot=dict(id='campus.plot.'+key,name=name,area=r['归口 Agent'],key=key,base=round(float(base),3),
            p=[round(x,3),round(float(base),3),round(z,3)],shape=rings(shape),
            source=r['来源'],hits=hit,model=model,contacts=obstacles,inventory=confirmed,patches=patches,
            label=r['工程标注'],survey=r['关联情况'])
        if site:plot['site']=site
        if r.get('原台账层数'):plot['floorsHint']=r['原台账层数']
        plots.append(plot)
        for b in refs[key]:
            uid=b['编号']
            if uid not in confirmed:
                candidates[uid]=dict(plot=plot['id'],outline=key,reason=b['建模情况'] if model>=4 else '缺少可核对的立面')
                continue
            observations=['campus.'+v for v in VIEWS.get(uid,[])]
            if site:observations=[s['id'] for s in catalog if s['id'].startswith('campus.'+site+'.')]
            binding=dict(map='campus',entity=plot['id'],outline=key,entries=observations,
                status='indoor-model' if site else 'exterior-model',
                evidence=['content/campus/plots.json#/'+str(n),'scripts/campus/plots.py'])
            if site:binding['site']=site
            if patches:binding['patches']=patches
            if uid=='QB-021':binding['scope']='OSM 点位 4540665445，外形取自上游 src/campus/dining.py 的餐厅主体，非测绘轮廓。'
            if uid=='NQ-017':
                binding.update(entity='arena.shell',plot=plot['id'],entries=['arena.point.north','arena.point.westWalk'],
                    status='playable-slice',scope='广场、西廊、北门、门厅、球场、两侧楼梯、观景廊及部分座席。未逐席验收全馆。')
                binding['evidence']+=['tests/grounds.test.ts','tests/interaction.test.ts','tests/transfers.test.ts','scripts/qa/journey.ts']
            bindings[uid]=binding
    missing=[b['编号'] for b in survey if b['建模情况'] in ['通用','专项'] and b['编号'] not in bindings]
    links=dict(schema=1,upstream='https://github.com/KevinYoung-Kw/scau-wushan',ref=SOURCE_ID,
               bindings=dict(sorted(bindings.items())),candidates=dict(sorted(candidates.items())))
    bind_corridors(plots,links,survey,catalog,json.loads((SOURCE/'corridors.json').read_bytes()))
    candidates=links['candidates'];bindings=links['bindings']
    (SOURCE/'plots.json').write_text('[\n'+',\n'.join(compact(p).decode() for p in plots)+'\n]\n',encoding='utf8')
    (SOURCE/'links.json').write_text(json.dumps(links,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print('plots',len(plots),'with walls',sum(p['model']>=4 for p in plots),'bindings',len(bindings),'candidates',len(candidates),'no mesh',missing)
    print('by district',Counter(p['area'] for p in plots if p['inventory']))
    for p in plots:
        if p.get('site') or (p['inventory'] and p['inventory'][0] in ('NQ-016','NQ-017','NQ-018','ZX-005','QB-021')):
            print(p['inventory'],p['key'],p['hits'])
if __name__=='__main__':main()
