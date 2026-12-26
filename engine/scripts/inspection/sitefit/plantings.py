# SPDX-License-Identifier: MIT
"""Compile tree membership, touching surfaces and shared visual recipes. No map writes."""
from pathlib import Path
from collections import Counter,defaultdict
import argparse
from identity import *

def support(l,site,row):
    # Tie a specimen to the exact wall of the imported planter/trunk. Do not add a second collider.
    coord=site['placement']
    key=row['key']
    src=row['source']
    px,py=(src['at'] if isinstance(src,dict) else src)[:2]
    walls=np.asarray(site['walls'])
    mid=(walls[:,:2]+walls[:,2:4])*.5
    matches=np.flatnonzero((np.linalg.norm(mid-[px,py],axis=1)<.002)&
                           (np.linalg.norm(walls[:,:2]-walls[:,2:4],axis=1)<.041)&
                           ((walls[:,5]-walls[:,4])>2))
    if not len(matches):return
    check(len(matches)==1,'Ambiguous source stem '+key)
    index=int(matches[0]);wall=walls[index]
    x,y,z=row['p']
    profiles=np.array([wall[4],wall[5]])+coord['translation'][2]-6.13
    active=[]
    for name,kind,_,_,p in l.physical_near((x-.41,z-.41,x+.41,z+.41),{'building'}):
        height=np.abs(p[:,:,1,None]-profiles).min(axis=2)
        radius=np.linalg.norm(p[:,:,[0,2]]-[x,z],axis=2)
        inside=((height<.006)&(radius<wall[6]+.032)).all(axis=1)
        if not inside.any():continue
        for first,count in l.contacted.get(name,()):check(not inside[first:first+count].any(),key+' collider already replaced')
        for start,n in spans(np.flatnonzero(inside)):
            active.append([name,start,n])
    check(sum(n for _,_,n in active)==12,'Incomplete contact '+key+str(active))
    return {'wall':index,'ends':profiles.round(4).tolist(),'sourceRadius':float(wall[6]),'spans':active}

def feature(key,record,wall):
    src=record['source']
    palm=record['kind']=='palms'
    # Derive the outline from the actual canopy. A palm measurement stops at
    # the growth point, a broadleaf one includes the tips of its shoots.
    width=round(float(record['radius'])*(.97 if palm else .904),3)
    local=(src if palm else src['at'])
    height=round(float(record['top']-local[2])/(1 if palm else (1.055 if key=='xy' else 1.129)),3)
    return dict(id='site.tree.'+record['key'],site=key,host='campus.plot.'+{'xy':'317102401','js':'205503549'}[key],
                name=('西园饭堂 · 'if key=='xy'else'教三 · ')+('临街棕榈' if palm else '湖侧树池' if key=='xy' else '内庭乔木')+
                    ' '+str(record['row']+1),p=record['p'],radius=width,h=height,code=5 if palm else 1 if key=='xy'else 0,
                white=(.97 if palm else 1.1) if key=='xy'else 0,source=record['key'],faces=record['survives'],contact=wall)

def attach(l,items):
    # Signed level/page/chunk + original, unmodified triangle ordinals.
    wanted=np.concatenate([ids for _,ids in items])
    labels=np.repeat(np.arange(len(items)),[len(ids)for _,ids in items])
    order=np.argsort(wanted)
    wanted,labels=wanted[order],labels[order]
    check(np.all(wanted[1:]>wanted[:-1]),'Different specimens claim the same face')
    resolved=np.zeros(len(wanted),bool)
    positions=np.array([r['p'] for r,_ in items])
    bounds=(*positions[:,[0,2]].min(axis=0)-12,*positions[:,[0,2]].max(axis=0)+12)
    output=defaultdict(list)
    for page,ch,fragment,first,n,y,step,mat in l.blocks_near(bounds):
        if mat:continue
        a=l.labels[first:first+n]
        candidates=np.flatnonzero((a>=wanted[0])&(a<=wanted[-1]))
        if not len(candidates):continue
        where=wanted.searchsorted(a[candidates])
        exact=(wanted[where]==a[candidates])
        take=candidates[exact]
        if not len(take):continue
        where=where[exact]
        check(not resolved[where].any() and len(where)==np.unique(where).size,'Repeated planting in render stream')
        resolved[where]=True
        for start,count in l.occupied.get((page,ch),()):
            check(not np.any((take>=start)&(take<start+count)),'Already retired '+page+' '+str(ch))
        check((page,ch) not in l.road_chunks,'Needs explicit shared road edge '+page)
        marks=labels[where]
        extents=np.concatenate(([0],np.flatnonzero((np.diff(take)!=1)|(np.diff(marks)!=0))+1,[len(take)]))
        spans=[[int(take[i]),int(j-i),int(marks[i])]for i,j in zip(extents,extents[1:])]
        output[page].append([ch,n,*[v for r in spans for v in r]])
    check(resolved.all(),'Missing source triangles')
    return dict(output)

def survey(l,pack):
    sites={s['id']:s for s in load('walk')['sites']}
    matched=[];other=[]
    for row,ids in match_plants(pack):
        key=row['key'].split('.')[0]
        wall=support(l,sites[key],row)
        # Upper-level glasshouse fronds and hand-trained canopies are not interchangeable trunks.
        if not wall or key not in ('xy','js'):
            other.append(dict(source=row['key'],p=row['p'],faces=len(ids),
                        reason='no-independent-stem' if not wall else 'requires-specific-form'))
            continue
        same=np.linalg.norm(l.roots[:,[0,2]]-np.array(row['p'])[[0,2]],axis=1).min()
        check(same>.8,'Conflicting base tree '+row['key'])
        matched.append((feature(key,row,wall),ids))
    output=dict(schema=1,geometry=l.atlas['geometry']['sha256'],contact=l.atlas['contact']['sha256'],
                source=l.atlas['source'],planting=PINS['planting.json'],trees=[r for r,_ in matched],pages=attach(l,matched))
    return output,other

def save(output,doc):
    output.parent.mkdir(parents=True,exist_ok=True)
    output.write_text(json.dumps(doc,ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n')

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--upstream',type=Path,required=True,help='Read-only scau-wushan checkout at the pinned revision')
    p.add_argument('--lineage',type=Path,required=True)
    p.add_argument('--out',type=Path,required=True)
    args=p.parse_args()
    l=Ledger(Path('.'),args.lineage)
    document,preserved=survey(l,args.upstream/'tools/site-geometry')
    save(args.out/'sitePlantings.json',document)
    save(args.out/'preserved.json',preserved)
    print(len(document['trees']),'live trees;',sum(t['faces']for t in document['trees']),'source triangles;',len(preserved),'unique forms retained')
