// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {islands,parse,glb} from './work-geometry.mjs'
import {transfer} from './work-transfer.mjs'

const read=file=>readFileSync('local/v15/rebind/'+file)
const json=file=>JSON.parse(read(file))
const tmp=new T.Vector3(),pt=new T.Vector3()
async function mesh(name){
  const {doc,bin}=parse(read(name+'.glb'))
  // Node has no graphics context. Preserve bones/weights and only remove
  // colour maps. Browser review loads each GLB unchanged.
  for(const m of doc.materials)delete m.pbrMetallicRoughness?.baseColorTexture
  delete doc.images;delete doc.textures
  const b=glb(doc,bin)
  return (await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'')).scene
}
function probe(trike,body,ranges,side){
  const k=ranges.findIndex(o=>o.name==='Hand.'+side)
  assert(k>=0)
  const start=ranges[k].start,end=ranges[k+1]?.start??body.geometry.attributes.position.count
  const fork=trike.getObjectByName('Fork'),g=fork.geometry,ix=g.index.array
  const sign=side==='L'?1:-1
  const shell=islands({g}).filter(({p,s})=>p.x*sign>.25&&p.y>1&&s.x>.11&&s.x<.16&&s.y>.037&&s.y<.08&&s.z>.05)
  assert.equal(shell.length,1)
  const vertices=new Set(shell[0].v.map(v=>v.i)),triangles=[]
  const v=i=>new T.Vector3().fromBufferAttribute(g.attributes.position,ix[i])
  for(let j=0;j<ix.length;j+=3)if(vertices.has(ix[j])){
    const tri=new T.Triangle(v(j),v(j+1),v(j+2)),n=tri.getNormal(new T.Vector3())
    if(!n.lengthSq())continue
    if(n.dot(tmp.subVectors(tri.a,shell[0].p))<0)n.negate()
    triangles.push({tri,n})
  }
  assert(triangles.length>=12)
  const inverse=new T.Matrix4(),closest=new T.Vector3()
  return ()=>{
    inverse.copy(fork.matrixWorld).invert().multiply(body.matrixWorld)
    let gap=Infinity,contacts=0,inside=0,depth=0
    for(let i=start;i<end;i++){
      body.getVertexPosition(i,pt).applyMatrix4(inverse)
      let min=Infinity,inward=false
      for(const {tri,n} of triangles){
        tri.closestPointToPoint(pt,closest)
        const d=closest.distanceToSquared(pt)
        if(d<min){min=d;inward=n.dot(tmp.subVectors(pt,closest))<0}
      }
      const mm=1e3*Math.sqrt(min)
      if(inward){inside++;depth=Math.max(depth,mm)}
      if(mm<5)contacts++
      gap=Math.min(gap,mm)
    }
    return {gap:+gap.toFixed(2),contacts,inside,depth:+depth.toFixed(2)}
  }
}
function footProbes(body,ranges){
  const start=ranges.find(p=>p.name==='TrainerSole').start,end=ranges.find(p=>p.name==='TrainerUpper').start
  const left=[],right=[]
  for(let i=start;i<end;i++)(body.geometry.attributes.position.getX(i)>0?left:right).push(i)
  return ()=>[left,right].map(indices=>{
    let min=Infinity
    for(const i of indices){
      body.getVertexPosition(i,pt).applyMatrix4(body.matrixWorld)
      min=Math.min(min,pt.y)
    }
    return min
  })
}
// Intersect skinned denim with the actual upper cushion surface.
// The fork check is a lower bound from face vertices to local mirror
// boxes, including the stem on the orchard trike.
function seating(rig,root,m,feet){
  const shell=root.getObjectByName('Chassis')??root.getObjectByName('Cabin')
  const g=shell.geometry,ix=g.index.array
  const pad=islands({g}).find(({p,s})=>p.y>.695&&p.y<.8&&p.z>0&&s.x>.7&&s.y>.08&&s.y<.12&&s.z>.38)
  const pts=new Set(pad.v.map(v=>v.i)),tri=[]
  const v=i=>new T.Vector3().fromBufferAttribute(g.attributes.position,ix[i])
  for(let i=0;i<ix.length;i+=3)if(pts.has(ix[i]))tri.push([v(i),v(i+1),v(i+2)])
  const [hx,hy,hz]=m.seats[0].hip,ray=new T.Ray(new T.Vector3(),new T.Vector3(0,-1,0))
  const fork=root.getObjectByName('Fork')
  const mirrors=islands({g:fork.geometry}).filter(({p,s})=>p.y>1.23&&s.y>.05)
  const pants=rig.getObjectByName('Pants'),body=rig.getObjectByName('Body'),face=rig.getObjectByName('Face')
  const mm=n=>+((1e3*n).toFixed(2))
  const head=rig.getObjectByName('head')
  return ()=>{
    pants.skeleton.update();face.skeleton.update();body.skeleton.update()
    let low=Infinity,shin=Infinity,clearance=Infinity
    const soles=feet().map((y,i)=>y-m.seats[0].feet[i][1])
    for(let i=0;i<pants.geometry.attributes.position.count;i++){
      pants.getVertexPosition(i,pt).applyMatrix4(pants.matrixWorld)
      if(pt.y<pad.b.min.y){shin=Math.min(shin,pt.z-pad.b.max.z);continue}
      if(pt.y>hy||pt.z>pad.b.max.z||pt.z<pad.b.min.z)continue
      ray.origin.set(pt.x,hy,pt.z)
      for(const [a,b,c] of tri)if(ray.intersectTriangle(a,b,c,false,tmp))low=Math.min(low,pt.y-tmp.y)
    }
    if(mirrors.length){
      const toFork=fork.matrixWorld.clone().invert().multiply(face.matrixWorld)
      for(let i=0;i<face.geometry.attributes.position.count;i++){
        face.getVertexPosition(i,pt).applyMatrix4(toFork)
        for(const {b} of mirrors)clearance=Math.min(clearance,b.distanceToPoint(pt))
      }
    }
    head.getWorldPosition(pt)
    const lean=180/Math.PI*Math.atan2(Math.hypot(pt.x-hx,pt.z-hz),pt.y-hy)
    return {pad:mm(low),shin:mm(shin),soles:soles.map(mm),lean:+lean.toFixed(2),forkClearance:mirrors.length?mm(clearance):null}
  }
}
for(const id of ['f76Orchard','f76Post','hsCanopyTrike']){
  const name=process.argv[2]||'ning'
  const rig=await mesh(name),vehicle=await mesh('fleet/'+id)
  const m=json('fleet/'+id+'.json'),ranges=json('bind/'+name+'.parts.json').Body
  const {step,count,exitCount,lock,root}=transfer(m,rig,vehicle)
  const body=rig.getObjectByName('Body')
  assert(body.isSkinnedMesh)
  const checks=['L','R'].map(side=>probe(root,body,ranges,side))
  const feet=footProbes(body,ranges),sit=seating(rig,root,m,feet)
  const data={id,name,lock:+lock.toFixed(4),supports:[]}
  for(const phase of ['enter','steer','exit']){
    const frames=phase==='steer'?60:phase==='enter'?count:exitCount
    let unsupported=0,samples=0,maxDepth=0,maxGap=0,minContacts=Infinity,worst=0
    for(let j=0;j<=Math.ceil(frames);j++){
      const v=Math.min(1,j/frames),t=phase==='steer'?1:phase==='enter'?v:1-v
      step(t,phase==='steer'?lock*Math.sin(v*2*Math.PI):0,phase==='exit')
      if(phase==='steer'&&[0,15,45].includes(j))data.supports.push(sit())
      body.skeleton.update()
      if(t<.25)continue
      if(t>=.33){
        // The outside foot stays on ground until the inner foot lands.
        const [outer,inner]=feet()
        const error=t<.482?Math.abs(outer):Math.abs(inner-m.seats[0].feet[1][1])
        unsupported=Math.max(unsupported,error*1e3)
      }
      for(const read of checks){
        const {gap,contacts,depth}=read()
        if(depth>maxDepth){maxDepth=depth;worst=t}
        if(t>=.86){
          samples++
          minContacts=Math.min(contacts,minContacts)
          maxGap=Math.max(maxGap,gap)
        }
      }
    }
    data[phase]={samples,unsupported:+unsupported.toFixed(2),maxDepth,maxGap,minContacts,worst:+worst.toFixed(3)}
  }
  console.log(JSON.stringify(data))
  for(const {pad,soles,lean,shin,forkClearance} of data.supports){
    assert(pad>=-15&&pad<=2&&shin>20,'unsupported or clipped denim')
    assert(soles.every(y=>Math.abs(y)<2),'sole clearance')
    assert(lean<45&&(forkClearance===null||forkClearance>50),'upper body clearance')
  }
  for(const {maxGap,maxDepth,minContacts,unsupported} of [data.enter,data.steer,data.exit]){
    assert(unsupported<2,'step-through lost both supports')
    assert(maxGap<5&&minContacts>=3,'lost grip')
    assert(maxDepth<5,'interpenetrating grip')
  }
}
