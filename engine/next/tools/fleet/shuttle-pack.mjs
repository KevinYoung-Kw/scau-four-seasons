// SPDX-License-Identifier: MIT
// The code licence does not relicense source/derived vehicle artwork.
import {Matrix4,DoubleSide,Raycaster} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {V,a,bounds,points} from './shuttle-geometry.mjs'
import assert from 'node:assert/strict'

const words=(...ns)=>Buffer.from(new Uint32Array(ns).buffer)
const pad=b=>Buffer.alloc((-b.length)&3)
function finish(g){
  const channels=new Uint16Array(g.attributes.position.count*2)
  // Convert the mobile model's normalized surface bytes to the same two
  // unsigned normalized channels as the rest of the fleet.
  const p=g.attributes._ws_pbr
  for(let i=0;i<p.count;i++){
    channels[2*i]=Math.round(65535*p.getX(i))
    channels[2*i+1]=Math.round(65535*p.getY(i))
  }
  return channels
}
export function pack({parts,id,source,sourceSHA256},license,credit){
  const doc={
    asset:{version:'2.0',generator:'Wushan · shuttle',copyright:credit,
      extras:{source,sourceSHA256,license,modified:'2026-12-26',id}},
    scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],materials:[],accessors:[],bufferViews:[],buffers:[{byteLength:0}]
  }
  const chunks=[]
  function write(data,componentType,type,count,extra={}){
    const byteOffset=doc.buffers[0].byteLength
    const b=Buffer.from(data.buffer,data.byteOffset,data.byteLength),padding=pad(b)
    chunks.push(b,padding)
    doc.buffers[0].byteLength+=b.length+padding.length
    const bufferView=doc.bufferViews.length
    doc.bufferViews.push({buffer:0,byteOffset,byteLength:b.length,target:type==='SCALAR'?34963:34962})
    return doc.accessors.push({bufferView,componentType,type,count,...extra})-1
  }
  for(const [name,{geometry:g,material:{roughness,metalness,alpha}}] of Object.entries(parts)){
    const {position:p,normal:n,color:c}=g.attributes
    const b=bounds(points(g))
    const attributes={
      POSITION:write(p.array,5126,'VEC3',p.count,{min:a(b.min),max:a(b.max)}),
      NORMAL:write(n.array,5126,'VEC3',n.count),
      COLOR_0:write(c.array,c.normalized?5123:5126,'VEC'+c.itemSize,c.count,c.normalized?{normalized:true}:{}),
      _COAT:write(finish(g),5123,'VEC2',p.count,{normalized:true})
    }
    const material=doc.materials.length,mesh=doc.meshes.length
    doc.materials.push({name,pbrMetallicRoughness:{baseColorFactor:[1,1,1,alpha],
      roughnessFactor:roughness,metallicFactor:metalness},...(alpha<1?{alphaMode:'BLEND',doubleSided:true}:{})})
    const indices=write(g.index.array,g.index.array.BYTES_PER_ELEMENT===2?5123:5125,'SCALAR',g.index.count)
    doc.meshes.push({name,primitives:[{attributes,indices,material}]})
    doc.scenes[0].nodes.push(doc.nodes.length)
    doc.nodes.push({name,mesh})
  }
  const bytes=Buffer.from(JSON.stringify(doc))
  const json=Buffer.concat([bytes,pad(bytes).fill(32)])
  const bin=Buffer.concat(chunks)
  return Buffer.concat([words(0x46546c67,2,28+json.length+bin.length,json.length,0x4e4f534a),
    json,words(bin.length,0x004e4942),bin])
}
export async function verify(bytes,mount){
  const {scene,parser:{json}}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,'')
  const nodes=new Map(scene.children.map(m=>[m.name,m]))
  assert.equal(nodes.size,json.nodes.length)
  assert.equal(json.asset.extras.license,mount.license)
  assert.equal(json.asset.extras.sourceSHA256,mount.sourceSHA256)
  const moving=new Set()
  for(const n of [...mount.wheels.map(w=>w.mesh),...mount.doors.flatMap(d=>d.step?[...d.meshes,d.step.mesh]:d.meshes),...mount.steering.meshes]){
    assert(!moving.has(n)&&nodes.has(n),'Missing or shared moving mesh '+n);moving.add(n)
  }
  let triangles=0
  for(const n of nodes.values()){
    assert(n.isMesh&&!n.children.length&&n.matrix.equals(new Matrix4()))
    const g=n.geometry
    triangles+=g.index.count/3
    assert(g.index.array.every(i=>i<g.attributes.position.count))
    for(const att of Object.values(g.attributes))assert(att.array.every(Number.isFinite))
  }
  let gap=0
  for(const w of mount.wheels){
    const p=points(nodes.get(w.mesh).geometry)
    assert(w.width>0&&w.radius>0&&Math.abs(w.hub[1]-w.radius)<.0001)
    for(let i=0;i<72;i++){
      const angle=i*Math.PI/36,cos=Math.cos(angle),sin=Math.sin(angle)
      const low=p.reduce((y,v)=>Math.min(y,w.hub[1]+(v.y-w.hub[1])*cos-(v.z-w.hub[2])*sin),Infinity)
      gap=Math.max(gap,Math.abs(low))
    }
  }
  assert(gap<.003,'Rolling support outside tolerance '+gap)
  for(const mesh of nodes.values())mesh.material.side=DoubleSide
  const ray=new Raycaster()
  const cast=(names,p,d,span)=>{
    ray.set(V(...p).addScaledVector(d,-span),d)
    ray.far=2*span
    const hit=ray.intersectObjects(names.map(n=>nodes.get(n)),false)[0]
    return hit?span-hit.distance:undefined
  }
  const deck=mount.id==='coach'?['cockpit','body']:mount.kind==='cart'?['Chassis']:['body']
  const down=V(0,-1,0)
  let seatError=0,soleError=0
  for(const [i,s] of mount.seats.entries()){
    if(mount.kind==='cart'&&i===0)continue
    const [x,y,z]=s.hip
    const hit=cast(deck,[x,y-.088,z],down,.022)
    assert(hit!==undefined,'Unsupported seat '+i)
    seatError=Math.max(seatError,Math.abs(hit))
    if(mount.kind==='cart')continue // legs hanging past basket edge
    for(const [u,v,w] of s.feet){
      const pad=cast(deck,[u,v-.002,w],down,.012)
      assert(pad!==undefined,'Unsupported heel '+i)
      soleError=Math.max(soleError,Math.abs(pad))
    }
    for(const [j,p] of s.approach.entries()){
      const stair=mount.id==='coach'&&j===0
      if(p[1]===0)continue
      const step=stair?mount.doors[s.door].step:undefined
      const origin=step?a(V(...p).sub(V(...step.slide))):p
      const stand=cast(step?[step.mesh]:deck,origin,down,.018)
      assert(stand!==undefined&&Math.abs(stand)<.008,'No path footing '+i+' '+j)
    }
  }
  assert(seatError<.003&&soleError<.003)
  const controls=mount.steering.meshes.length?mount.steering.meshes:['Chassis']
  for(const q of mount.steering.grips){
    const radius=cast(controls,q,V(...mount.steering.axis).normalize().negate(),.045)
    assert(radius>.008&&radius<.035,'Missing control at '+q)
  }
  let portalSamples=0
  if(mount.id==='coach')for(const d of mount.doors){
    const side=Math.sign(d.hinge[0]),through=V(-side,0,0)
    const touch=cast(d.meshes,d.handle,through,.085)
    assert(touch!==undefined&&Math.abs(touch)<.002)
    const post=cast(['body'],d.rail,through,.03)
    assert(post!==undefined&&Math.abs(post)<.006)
    // Fully retracted panel must clear both jambs and glass. Trace a
    // 54 cm x 154 cm vertical grid through the actual body and cabin.
    for(const n of d.meshes){
      const node=nodes.get(n)
      node.position.fromArray(d.slide)
      node.updateMatrixWorld()
    }
    for(let y=0;y<15;y++)for(let z=-3;z<=3;z++){
      const p=[d.hinge[0],d.sill[1]+.487+y*.11,d.sill[2]+z*.09]
      assert.equal(cast([...deck,...d.meshes],p,through,.17),undefined)
      portalSamples++
    }
  }
  return {id:mount.id,nodes:nodes.size,triangles,bytes:bytes.length,seats:mount.seats.length,
    doors:mount.doors.length,portalSamples,seatErrorMM:+(seatError*1000).toFixed(3),
    heelErrorMM:+(soleError*1000).toFixed(3),rollingGapMM:+(gap*1000).toFixed(3)}
}
