// SPDX-License-Identifier: MIT
import * as T from 'three'
import {bonnetPanel} from './metal.mjs'
import {cloud} from './envelope.mjs'
import {cutPart} from './fracture.mjs'
import {attachedPose} from './release.mjs'
import {cutCovers,supportSkin} from './surface.mjs'
import {properties} from './mounts.mjs'
import {fittings,classify,covers} from './fixtures.mjs'

// Extract a complete cover, reflector, bracket, housing etc. The subset
// owns its buffers so a second instance of the same vehicle is independent.
function subset(geometry,triangles){
  const remap=new Map(),g=new T.BufferGeometry()
  g.setIndex(triangles.map(i=>{
    if(!remap.has(i))remap.set(i,remap.size)
    return remap.get(i)
  }))
  for(const [key,a] of Object.entries(geometry.attributes)){
    const n=a.itemSize,buffer=new Float32Array(remap.size*n)
    for(const [k,j] of remap)for(let i=0;i<n;i++)buffer[j*n+i]=a.getComponent(k,i)
    g.setAttribute(key,new T.BufferAttribute(buffer,n))
  }
  return g
}

function measure(slot){
  const bounds=new T.Box3(),data=[],v=new T.Vector3()
  for(const child of slot.free.children){
    const pos=child.geometry.attributes.position
    for(let i=0;i<pos.count;i++){
      v.fromBufferAttribute(pos,i)
      bounds.expandByPoint(v)
      data.push(v.x,v.y,v.z)
    }
  }
  const center=bounds.getCenter(v).toArray()
  const size=bounds.getSize(v).toArray()
  // Use measured extrema, including diagonal directions. An AABB on a
  // raked lamp or mirror leaves a conspicuous gap when it lies on the road.
  const samples=new Set()
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
    if(!x&&!y&&!z)continue
    let best=-Infinity,j=0
    for(let i=0;i<data.length;i+=3){
      const dot=x*data[i]+y*data[i+1]+z*data[i+2]
      if(dot>best){best=dot;j=i}
    }
    samples.add(j)
  }
  const points=Array.from(samples,i=>[data[i]-center[0],data[i+1]-center[1],data[i+2]-center[2]])
  for(const m of slot.free.children)m.geometry.translate(-center[0],-center[1],-center[2])
  const vertices=[]
  for(let i=0;i<data.length;i+=3)vertices.push([data[i],data[i+1],data[i+2]])
  return {...properties(slot.rule,slot.side),key:slot.key,center,size,points,cloud:cloud(vertices,center),
    steer:slot.steer,flexible:slot.flexible}
}

export function prepareKit(scene,body,p,id,components,gpu=false,templates){
  const rules=fittings(id,p),bins=new Map(),meshes=[]
  body.traverse(m=>{
    if(m.isMesh&&!m.userData.flap&&!m.userData.backing&&!m.userData.liner)meshes.push(m)
  })
  function group(match){
    if(!bins.has(match.key)){
      const free=new T.Group()
      free.visible=false
      free.name='released-'+match.key
      scene.add(free)
      const flexible=match.rule.flexible??(!!match.rule.nose||!!match.rule.joint||/^(duct|intake|grille)(-|$)/.test(match.key))
      bins.set(match.key,{...match,free,mounted:[],steer:false,flexible})
    }
    return bins.get(match.key)
  }
  const c=new T.Vector3(),d=new T.Vector3()
  for(const m of meshes){
    const g=m.geometry,idx=g.index.array,box=components(g)
    const kept=[],protectedIds=[],selection=new Map(),partition=new Map()
    for(let j=0;j<idx.length;j+=3){
      const b=box(idx[j])
      if(!selection.has(b)){
        const center=b.getCenter(c).multiplyScalar(1000).round().toArray()
        const size=b.getSize(d).multiplyScalar(1000).round().toArray()
        const match=classify(rules,m.name,m.material.name,center,size)
        if(match){
          const slot=group(match)
          const key=match.key+(match.lens?'/shield':'/base'+match.optic)
          if(!partition.has(key))partition.set(key,{slot,lens:match.lens,optic:match.optic,ids:[]})
          selection.set(b,partition.get(key).ids)
        }else{
          // The leading lip of the lid and the raised fascia seam share
          // a height, but must never be cut into the same releasable part.
          const lid=id==='su7'&&bonnetPanel(m.material.name,b)
          selection.set(b,lid?protectedIds:kept)
        }
      }
      selection.get(b).push(idx[j],idx[j+1],idx[j+2])
    }
    const panels=cutCovers(g,kept,covers(id,p,m),protectedIds)
    if(!partition.size&&!panels.length)continue
    if(!panels.length)g.setIndex(kept.concat(protectedIds))
    if(!g.index.count){m.userData.empty=true;m.visible=false}
    // Several projector barrels share a material and a rigid housing.
    // Keep each optical unit separate in the fracture inventory. Only
    // the opaque drawing can share a batch. Lenses retain their original
    // transparent sort centre and flexible covers keep their own field.
    const patches=[],batches=new Map()
    for(const {slot,lens,optic,ids} of partition.values()){
      const patch={slot,lens,optic,geometry:subset(g,ids)}
      patches.push(patch)
      if(!gpu||slot.flexible||m.material.transparent)continue
      const first=batches.get(slot)
      if(first){
        first.merged??=first.ids.slice()
        for(const id of ids)first.merged.push(id)
        patch.first=first
      }else{
        patch.ids=ids
        batches.set(slot,patch)
      }
    }
    for(const {geometry,...match} of panels){
      if(match.face)body.add(match.face)
      patches.push({slot:group(match),geometry})
    }
    for(const item of patches){
      const {slot,geometry:patch,lens,optic,first,merged}=item
      const light=slot.rule.material==='lamp'||slot.rule.material==='lens'
      if(slot.flexible)supportSkin(patch,.064)
      const dark=light&&!lens&&/led|illum/.test(m.material.name)
      const same=first&&dark===first.dark
      const loose=new T.Mesh(patch.clone(),same?first.loose:m.material.clone())
      loose.castShadow=m.castShadow;loose.receiveShadow=true
      if(loose.material.emissive)loose.material.emissive.set(0x000000)
      loose.material.side=T.DoubleSide
      loose.userData.lens=lens
      loose.userData.optic=optic
      if(dark&&!same){
        loose.material.color.multiplyScalar(.24)
        loose.material.roughness=Math.max(.46,loose.material.roughness)
      }
      slot.free.add(loose)
      if(first)continue
      item.loose=loose.material
      item.dark=dark
      const piece=new T.Mesh(merged?subset(g,merged):patch,light?m.material.clone():m.material)
      if(light&&piece.material.emissive)piece.userData.emission=piece.material.emissive.clone()
      piece.castShadow=m.castShadow;piece.receiveShadow=true
      piece.frustumCulled=false
      piece.name=m.name+'-'+slot.key
      piece.userData={...piece.userData,...m.userData,empty:false,fitting:slot.key}
      if(slot.flexible)piece.userData.cover=true
      if(piece.userData.pivot)slot.steer=true
      slot.mounted.push(piece)
      body.add(piece)
    }
  }
  const groups=Array.from(bins.values())
  const specs=groups.map(slot=>{
    const cached=templates?.get(slot.key)
    if(cached){
      slot.draw=cutPart(slot.free,cached.spec,true,cached)
      return cached.spec
    }
    const spec=measure(slot)
    if(slot.rule.nose)spec.nose=true
    const entry=templates&&{spec}
    slot.draw=cutPart(slot.free,spec,gpu,entry)
    if(entry?.buffers)templates.set(slot.key,entry)
    return spec
  })
  const matrix=new T.Matrix4(),pivot=new T.Vector3()
  function display(car){
    for(let i=0;i<groups.length;i++){
      const {mounted,free,draw,face}=groups[i],joint=car?.joints?.[i]
      if(draw?.prepare&&!joint?.crack){
        const crack=car?.upcomingJoints?.[i]?.crack
        if(crack)draw.prepare(crack)
      }
      if(face)face.visible=!!joint?.failed&&(groups[i].key==='cone'||car.wing.nose.cone<0)
      const active=joint&&!joint.failed&&!joint.load
      const pose=active&&!joint.spec.flexible&&attachedPose(car,joint)
      for(const piece of mounted){
        piece.visible=!joint?.failed&&!joint?.load
        if(!piece.visible)continue
        if(piece.userData.cover){piece.userData.tabs=joint;continue}
        if(piece.userData.emission)piece.material.emissive.copy(piece.userData.emission)
          .multiplyScalar(joint?.unplugged?0:1)
        if(!pose){piece.position.set(0,0,0);piece.quaternion.identity();continue}
        const r=pose.r
        matrix.set(r[0],r[1],r[2],0,r[3],r[4],r[5],0,r[6],r[7],r[8],0,0,0,0,1)
        piece.quaternion.setFromRotationMatrix(matrix)
        pivot.fromArray(joint.spec.center).applyQuaternion(piece.quaternion)
        piece.position.set(pose.x,pose.y,pose.z).sub(pivot)
      }
      const f=joint?.load??joint?.body
      free.visible=!!f||!!joint?.pieces
      if(draw&&joint?.pieces){
        draw(joint.pieces,joint.crack)
        continue
      }
      if(!f)continue
      free.position.set(f.x,f.y,f.z)
      const r=f.r
      matrix.set(r[0],r[1],r[2],0,r[3],r[4],r[5],0,r[6],r[7],r[8],0,0,0,0,1)
      free.quaternion.setFromRotationMatrix(matrix)
    }
  }
  return {specs,display}
}
