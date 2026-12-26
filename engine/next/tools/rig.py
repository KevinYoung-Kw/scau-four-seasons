#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Measure two unskinned C02 mesh sets and issue a shared, Y-up metre rig.

No reference to a prebound scene or an animation track. The rest transforms
are translations in canonical model axes. All inverse bind matrices are
computed from the new hierarchy. Primary labels follow VRM 1.0 human bones.
Bend relays and the hair chain are deliberately outside those standard slots.
Design references (no source copied):
https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/humanoid.md
https://github.com/pixiv/three-vrm/blob/dev/packages/three-vrm-core/src/humanoid/VRMHumanoidRig.ts
https://github.com/KhronosGroup/glTF-Tutorials/blob/main/gltfTutorial/gltfTutorial_020_Skins.md
"""
from pathlib import Path
import numpy as np
import json, sys, struct, hashlib
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix, diags
from scipy.sparse.csgraph import connected_components,dijkstra

INPUTS={
 'ning':('atelier/source07/ning.glb','88a452ed23ecd234a09064ffaadfb9085cb6d24ef07c4b5a0235ca53923e63f7'),
 'ning-varsity':('varsity/locked-campus_pants/ning.glb','7f3797022ccc6bf23115494cd14ce5bab7fcaded925676ad81c43f7335042b1c')
}
def check(ok,msg):
    if not ok:raise ValueError(msg)

def load(file,expected):
    b=file.read_bytes()
    check(hashlib.sha256(b).hexdigest()==expected,'Unexpected mesh input')
    k=struct.unpack_from('<I',b,12)[0]
    g=json.loads(b[20:20+k])
    check(not g.get('skins') and not g.get('animations'),'Static source meshes only')
    check(all(not set(n).intersection(('skin','translation','rotation','scale','matrix')) for n in g['nodes']),'Untransformed source required')
    def stream(id):
        a=g['accessors'][id];v=g['bufferViews'][a['bufferView']]
        dtype={5126:'<f4',5125:'<u4'}[a['componentType']]
        n=a['count']*{'VEC3':3,'SCALAR':1}[a['type']]
        return np.frombuffer(b,dtype,n,28+k+v['byteOffset']+a.get('byteOffset',0)).reshape(-1,3)
    result={}
    for m in g['meshes']:
        check(len(m['primitives'])==1,'One primitive per panel')
        p=m['primitives'][0]
        check(set(p['attributes']).issubset({'POSITION','NORMAL','COLOR_0','TEXCOORD_0'}),'Unbound geometry only')
        result[m['name']]=(stream(p['attributes']['POSITION']).astype(float),stream(p['indices']).astype(int))
    return result

def edge_graph(v,t,metric=False):
    a=t.ravel();b=t[:,[1,2,0]].ravel()
    e=np.unique(np.sort(np.stack((a,b),axis=1),axis=1),axis=0)
    e=e[e[:,0]!=e[:,1]]
    a,b=e.T
    length=np.maximum(np.linalg.norm(v[a]-v[b],axis=1),1e-8)
    values=length if metric else np.minimum(2,.008/length)
    graph=coo_matrix((values,(a,b)),shape=(len(v),len(v))).tocsr()
    return graph+graph.T

def split(v,t):
    count,label=connected_components(edge_graph(v,t),directed=False)
    return [np.flatnonzero(label==i) for i in range(count)]

def middle(v):
    return (np.max(v,axis=0)+np.min(v,axis=0))*.5
def row(v,y,tol=.009):
    subset=v[np.abs(v[:,1]-y)<tol]
    if not len(subset):subset=v[np.argsort(np.abs(v[:,1]-y))[:16]]
    return middle(subset)
def ramp(lo,hi,q):
    u=np.clip((q-lo)/(hi-lo),0,1)
    return u*u*(3-2*u)
def zeros(n):return np.zeros((n,len(nodes)))
def between(a,b,w):return a+(b-a)*w
def add(name,parent,p,how):
    idx[name]=len(nodes)
    nodes.append(dict(name=name,parent=parent,p=np.array(p,dtype=float),source=how))
    return nodes[-1]['p']

def digits(panel,side,sign,wrist):
    # Five discrete nail surfaces seed shortest paths over the hand triangles.
    # Folded digits can overlap in Euclidean space. Never classify by x alone.
    key='L' if sign==1 else 'R'
    v,t=panel['Hand.'+key]
    nails,nt=panel['Nails.'+key]
    islands=sorted(split(nails,nt),key=lambda ids:-np.mean(nails[ids,2]))
    check(len(islands)==5,'Five nail beds required')
    tips=np.array([middle(nails[ids]) for ids in islands])
    tree=cKDTree(v)
    ds=dijkstra(edge_graph(v,t,True),indices=tree.query(tips)[1])
    label=ds.argmin(0);distance=ds.min(0)
    check(np.isfinite(ds).all(),'Disconnected palm')
    wrist_ids=np.where(np.abs(v[:,1]-wrist[1])<.004)[0]
    data=[]
    for j,finger in enumerate(('Thumb','Index','Middle','Ring','Little')):
        # The bend span is proportional to the geodesic distance to the cuff.
        length=np.median(ds[j,wrist_ids])*(.39 if j==0 else .485)
        length=np.clip(length,.038,.092)
        parent=side+'Hand'
        names=[];knuckles=[]
        for tag,frac in zip(('Metacarpal','Proximal','Distal') if not j else ('Proximal','Intermediate','Distal'),(1.,.53,.215)):
            target=length*frac
            part=np.flatnonzero(label==j)
            near=part[np.argsort(np.abs(distance[part]-target))[:36]]
            p=middle(v[near])
            name=side+finger+tag
            add(name,parent,p,'Hand.'+key+' / nail '+str(j)+' surface-distance %.4f'%target)
            names.append(name);knuckles.append(target);parent=name
        data.append((names,knuckles,islands[j]))
    return label,distance,data

def measure(A,B):
    # Shared centres from the skin, trouser cross-sections and both jacket cuts.
    denim=A['Denim'][0];sole=A['TrainerSole'][0];ankle=A['Ankle'][0]
    liner=A['Sweatshirt_Fleece'][0];arm=B['Sweatshirt_Raglan'][0]
    face=A['Face'][0];ear=A['Ear.L'][0]
    pelvis_y=np.median(denim[denim[:,2]<np.min(denim[:,2])+.0015,1])
    pelvis=row(denim,pelvis_y)
    pelvis[1]=pelvis_y
    collar=face[:,1].min()
    neckbase=row(face,collar+.06)
    top=liner[:,1].max()
    add('origin',None,[0,0,0],'shoe support plane')
    hip=add('hips','origin',pelvis,'deepest seat section of denim')
    last='hips'
    for name,fraction in [('spine',.255),('chest',.586),('upperChest',.888)]:
        y=between(pelvis_y,top,fraction)
        c=row(liner,y)
        add(name,last,[0,y,c[2]],'fleece cross-section %.3f'%fraction)
        last=name
    add('neck',last,[0,neckbase[1],neckbase[2]],'neck collar section')
    e=middle(ear)
    add('head','neck',[0,between(e[1],neckbase[1],.23),e[2]],'ear centre toward occiput')
    for side,sign,key in [('left',1,'L'),('right',-1,'R')]:
        def hemi(a):return a[sign*a[:,0]>0]
        # Select the ankle cross-section at the common heel counter height.
        heel=np.mean([p['TrainerHeel'][0][:,1].max() for p in [A,B]])
        foot=row(hemi(ankle),heel,.004)
        shin=hemi(denim)
        cap=row(shin,between(foot[1],pelvis_y,.524))
        hipx=row(shin,pelvis_y-.075)[0]
        thigh=add(side+'UpperLeg','hips',[hipx,pelvis_y,pelvis[2]],'denim below joined crotch')
        add(side+'LowerLeg',side+'UpperLeg',cap,'knee section between heel and seat')
        add(side+'Foot',side+'LowerLeg',foot,'ankle at mean heel counter')
        shoe=hemi(sole);toe=middle(shoe[shoe[:,2]>np.percentile(shoe[:,2],83)])
        add(side+'Toes',side+'Foot',toe,'toe box')
        add(side+'HipFold','hips',thigh,'thigh crease rotation relay')
        add(side+'KneeFold',side+'UpperLeg',cap,'knee rotation relay')
        # Raglan sleeves and the hand are separate captures of the same subject.
        hand=A['Hand.'+key][0];cuff=hemi(B['Sweatshirt_Cuffs'][0])
        wrist=row(hand,between(cuff[:,1].min(),hand[:,1].max(),.37),.006)
        shoulderY=between(top,wrist[1],.138)
        shoulder=row(hemi(arm),shoulderY,.012)
        upper=nodes[idx['upperChest']]['p']
        collarbone=between(upper,shoulder,.26)
        collarbone[1]=between(shoulderY,top,.46)
        elbow=row(hemi(arm),between(shoulderY,wrist[1],.543),.012)
        add(side+'Shoulder','upperChest',collarbone,'raglan yoke')
        add(side+'UpperArm',side+'Shoulder',shoulder,'raglan shoulder section')
        add(side+'LowerArm',side+'UpperArm',elbow,'raglan elbow section')
        add(side+'Hand',side+'LowerArm',wrist,'cuff overlapping palm')
        add(side+'ShoulderFold',side+'Shoulder',shoulder,'deltoid rotation relay')
        add(side+'ElbowFold',side+'UpperArm',elbow,'sleeve rotation relay')
        add(side+'WristFold',side+'LowerArm',wrist,'cuff rotation relay')
        fingerData[side]=digits(A,side,sign,wrist)
    knot=middle(np.vstack([v for name,(v,t) in A.items() if name.startswith('Scrunchie')]))
    locks=np.vstack([v for name,(v,t) in A.items() if name.startswith('Fall.')])
    add('ponytail01','head',knot,'scrunchie midpoint')
    for k in range(2,6):
        f=(k-1)/4.36
        p=row(locks,between(knot[1],locks[:,1].min(),f),.008)
        add('ponytail%02d'%k,'ponytail%02d'%(k-1),p,'tail section %.3f'%f)
    add('ponytailTip','ponytail05',middle(locks[locks[:,1]<locks[:,1].min()+.008]),'hair tips')

def skin(name,v,t):
    n=len(v);x,y,z=v.T;ax=abs(x)
    W=zeros(n)
    def apply(key,val=1):W[:,idx[key]]+=val
    def joint(key):return nodes[idx[key]]['p']
    L=x>=0
    def chain(names,weight,column,centres):
        weight=np.broadcast_to(weight,(n,))
        for i,name in enumerate(names):
            val=weight
            if i:val=val*ramp(centres[i-1],centres[i],column)
            if i+1<len(names):val=val*(1-ramp(centres[i],centres[i+1],column))
            apply(name,val)
    if name.startswith(('Hand.','Nails.')):
        side='left' if name.endswith('.L') else 'right'
        labels,distance,data=fingerData[side]
        for j,(bones,knuckles,ids) in enumerate(data):
            if name.startswith('Nails.'):W[ids,idx[bones[-1]]]=1
            else:
                part=labels==j
                far,mid,near=knuckles
                chain([side+'Hand']+bones,part,distance,[1.15*far,.8*far,mid*.81,near*.57])
        if name.startswith('Hand.'):
            # Keep the palm joined across watershed boundaries.
            W=smooth(v,t,W,4)
            amount=ramp(joint(side+'Hand')[1]-.025,joint(side+'Hand')[1]+.018,y)
            W*=1-amount[:,None]
            apply(side+'WristFold',amount*.74)
            apply(side+'LowerArm',amount*.26)
    elif name.startswith('Trainer'):
        for side,mask in [('left',L),('right',~L)]:apply(side+'Foot',mask)
    elif name.startswith('Denim') or name=='Ankle':
        for side,mask in [('left',L),('right',~L)]:
            knee=joint(side+'LowerLeg')[1];hip=joint('hips')[1];ank=joint(side+'Foot')[1]
            if name=='Ankle':
                u=ramp(ank-.015,ank+.048,y)
                apply(side+'LowerLeg',mask*u);apply(side+'Foot',mask*(1-u))
            else:
                # Fade to shared waist at the inseam. The detached pockets
                # and stitching use exactly the same continuous field.
                seam=ramp(hip-.133,hip-.054,y)*(1-np.clip((ax-.002)/.088,0,1))
                apply('hips',mask*seam)
                w=mask*(1-seam)
                chain([side+'LowerLeg',side+'KneeFold',side+'UpperLeg',side+'HipFold','hips'],
                      w,y,[knee-.106,knee,knee+.106,hip-.057,hip+.101])
    elif name.startswith('Sweatshirt_'):
        sleeve=np.zeros(n,dtype=bool)
        if name in ('Sweatshirt_Raglan','Sweatshirt_Cuffs'):sleeve[:]=True
        if name in ('Sweatshirt_Fleece','Sweatshirt_Binding'):
            for ids in split(v,t):
                if ax[ids].min()>.111 and y[ids].min()<1.1:sleeve[ids]=True
        # The sleeve and body overlap below the armpits. Use island membership
        # there, only mixing the seam field in the actual shoulder cap.
        share=np.clip((y-.938)/.128,0,1)
        mix=np.clip((ax-.048)/.164,0,1)
        armWeight=between(sleeve.astype(float),mix,share)
        if name not in ('Sweatshirt_Fleece','Sweatshirt_Binding','Sweatshirt_Raglan','Sweatshirt_Cuffs'):armWeight[:]=0
        for side,mask in [('left',L),('right',~L)]:
            elbow=joint(side+'LowerArm')[1];wrist=joint(side+'Hand')[1];top=joint(side+'UpperArm')[1]
            w=mask*armWeight
            chain([side+'WristFold',side+'LowerArm',side+'ElbowFold',side+'UpperArm',side+'ShoulderFold',side+'Shoulder'],
                  w,y,[wrist-.003,wrist+.082,elbow,elbow+.106,top-.008,top+.088])
        chest=['hips','spine','chest','upperChest']
        chain(chest,1-armWeight,y,[joint(b)[1] for b in chest])
    elif name=='Face':
        chain(['upperChest','neck','head'],1,y,[joint('neck')[1]-.058,joint('neck')[1],joint('neck')[1]+.069])
    elif name.startswith(('Fall.','Cards.Tail','LooseFibres')):
        root=joint('ponytail01')
        free=ramp(root[2]+.01,root[2]-.055,z)
        apply('head',1-free)
        chain(['ponytail%02d'%k for k in range(1,6)],free,-y,[-joint('ponytail%02d'%k)[1] for k in range(1,6)])
    elif name.startswith(('Ear.','Eye.','Iris.','Lid.','Lash.','Rim.','Crown','Swept.','Fringe.','Scrunchie.','Cards.')):
        apply('head')
    else:raise ValueError('Unclassified mesh '+name)
    check(abs(W.sum(1)-1).max()<1e-6,name+' lost coverage')
    return W

def smooth(v,t,W,rounds):
    graph=edge_graph(v,t)
    graph=diags(1/np.maximum(graph.sum(axis=1).A1,1e-7))@graph
    prior=W.copy()
    for _ in range(rounds):W=.45*W+.47*(graph@W)+.08*prior
    return W/W.sum(1)[:,None]

def bind(d,code,out):
    fields={k:skin(k,v,t) for k,(v,t) in d.items()}
    # Share weights across duplicated UV edges. Two fabric layers may touch
    # spatially without sharing edges, so only weld coincident seam samples.
    seams={}
    for family in ['Sweatshirt','Denim']:
        names=[k for k in d if k.startswith(family)]
        V=np.vstack([d[k][0] for k in names]);W=np.vstack([fields[k] for k in names])
        offsets=np.cumsum([0]+[len(d[k][0]) for k in names])
        T=np.vstack([d[k][1]+offsets[i] for i,k in enumerate(names)])
        _,pick,rev=np.unique(np.round(V,6),axis=0,return_index=True,return_inverse=True)
        rev=rev.reshape(-1)
        merged=zeros(len(pick));np.add.at(merged,rev,W)
        merged/=np.bincount(rev)[:,None]
        filtered=smooth(V[pick],rev[T],merged,7)
        field=filtered[rev]
        for i,k in enumerate(names):fields[k]=field[offsets[i]:offsets[i+1]]
        seams[family]={'coincidentVertices':len(V)-len(pick),'maxPostWeldDelta':float(np.max(abs(field-field[pick][rev])))}
    result={'parts':{},'seams':seams}
    with (out/(code+'.weights')).open('wb') as f:
        for name,W in fields.items():
            indices=np.argsort(-W,axis=1,kind='stable')[:,:4]
            weights=np.take_along_axis(W,indices,axis=1)
            weights/=weights.sum(1)[:,None]
            weights=weights.astype('<f4')
            result['parts'][name]={'count':len(W),'offset':f.tell(),
                'joints':[nodes[i]['name'] for i in np.flatnonzero(W.max(0)>.002)],
                'maxError':float(np.max(abs(weights.sum(1)-1)))}
            f.write(indices.astype('u1').tobytes());f.write(weights.tobytes())
    return result

def hierarchy():
    result=[]
    for node in nodes:
        p=node['p'];parent=node['parent']
        origin=np.zeros(3) if not parent else nodes[idx[parent]]['p']
        world=np.eye(4);world[:3,3]=p
        inv=np.linalg.inv(world)
        check(np.allclose(world@inv,np.eye(4)),'bad inverse bind')
        result.append(dict(name=node['name'],parent=None if not parent else idx[parent],position=p.tolist(),
                        translation=(p-origin).tolist(),inverse=inv.T.flatten().tolist(),source=node['source']))
    return result

if __name__=='__main__':
    src,out=map(Path,sys.argv[1:3]);out.mkdir(parents=True,exist_ok=True)
    nodes=[];idx={};fingerData={}
    sets={k:load(src/f,s) for k,(f,s) in INPUTS.items()}
    measure(sets['ning'],sets['ning-varsity'])
    result={'space':'metres; rest rotations identity; X anatomical left, Y up, Z forward',
            'inputs':INPUTS,'joints':hierarchy(),'skins':{k:bind(v,k,out) for k,v in sets.items()}}
    (out/'rig.json').write_text(json.dumps(result,indent=2))
