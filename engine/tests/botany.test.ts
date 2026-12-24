// SPDX-License-Identifier: MIT
import {strict as assert} from 'node:assert'
import test from 'node:test'
import * as T from 'three'
import {families,family,tree} from '../src/view/botany/forms'
import {earth,drape,allowance} from '../src/view/botany/ground'
import {GrassGrid,rootInset} from '../src/view/botany/grass'
import {tuft} from '../src/view/botany/meadow'
import {lawnHeight} from '../src/view/grounds/terrain'
import {ShadeField} from '../src/view/botany/shade'
import type {SurfaceData} from '../src/content/surface'

test('botany / nine source classes keep shape, finite geometry, atlas and level budgets',()=>{
  assert.deepEqual(Array.from({length:9},(_,i)=>family(i)),[0,1,2,2,3,4,2,2,2])
  for(const compact of [true,false])for(const form of families){
    let last=Infinity
    for(let band=0;band<3;band++){
      const {leaves,wood}=tree(form,band,compact)
      const faces=(leaves.index!.count+wood.index!.count)/3
      assert.ok(faces>0&&faces<last&&faces<=[1800,460,120][band])
      last=faces
      for(const g of [leaves,wood]){
        for(const a of Object.values(g.attributes))assert.ok(a.array.every(Number.isFinite))
        assert.ok(g.index!.array.every(i=>i<g.attributes.position.count))
      }
      wood.computeBoundingBox()
      assert.ok(wood.boundingBox!.min.y<0)
      assert.ok(leaves.attributes.uv.array.every(t=>t>0&&t<1))
      assert.deepEqual(leaves.attributes.position.array,tree(form,band,compact).leaves.attributes.position.array)
    }
  }
})

function sample(){
  const grid={
    shape:{tile:32,x:0,z:0,step:1},cols:32,
    pages:new Map(),forest:new Map([[0,[0]]]),trees:new Float32Array([1,1.2,1,4,10,3]),
    cell:(x:number,z:number)=>Math.floor(x/32)*65536+Math.floor(z/32),
    height:(x:number,z:number)=>x===1&&z===1?1.2:1,
    omitted:()=>false,isWet:()=>false,inBounds:()=>true
  }
  return grid as unknown as SurfaceData
}
const ground=()=>Int16Array.from([0,92,0,400,92,0,0,92,400])
const ink=(k:number)=>Uint8Array.from([55,141,99,k,55,141,99,k,55,141,99,k])

test('botany / one constrained in-face sample preserves all three edges, paint and survey',()=>{
  const data=sample(),original=data.trees.slice()
  const a=drape(data,ground(),ink(4),0,0,0,.01,allowance(48))
  assert.equal(a.added,2)
  assert.deepEqual(a.parents,Uint32Array.of(0))
  assert.equal(a.position.length,27)
  assert.deepEqual(a.position.slice(0,6),ground().slice(0,6))
  assert.deepEqual(a.position.slice(9,15),ground().slice(3,9))
  assert.deepEqual([...a.position.subarray(6,9)],[100,120,100])
  for(let j=0;j<3;j++){
    assert.deepEqual(a.ink.subarray(12*j,12*j+12),ink(4))
    const k=9*j,x=a.position[k],z=a.position[k+2]
    assert.equal(a.position[k+3],a.position[(k+9)%27])
    assert.equal(a.position[k+5],a.position[(k+9)%27+2])
    assert.ok(x===0||z===0)
  }
  assert.deepEqual(data.trees,original)
  assert.equal(drape(data,ground(),ink(7),0,0,0,.01,allowance(47)).added,0)
})

test('botany / pavement, water, decks, omitted cells and neighbouring imported sites stay untouched',()=>{
  const data=sample()
  for(const k of [0,3,5,6,8,9,40,70])assert.deepEqual(drape(data,ground(),ink(k),0,0,0,.01,2).position,ground())
  for(const keep of [{isWet:()=>true},{omitted:()=>true},{inBounds:()=>false},{roads:{bridge:()=>true}},
    {roads:{bridge:()=>false,nearDeck:()=>true}},{pages:new Map([[65537,[{kind:'floor'}]]])}]){
    const d=Object.assign(sample(),keep)
    assert.equal(earth(d,1,1,1),undefined)
    assert.deepEqual(drape(d,ground(),ink(4),0,0,0,.01,2).position,ground())
  }
  assert.equal(earth(data,1,5,1),undefined)
})

test('botany / shelter is anchored to the tile while seasons can change every frame',()=>{
  const field=new ShadeField(sample(),true),eye=new T.Vector3()
  const map=field.uniforms.treeShade.value
  field.update(eye,'summer')
  const version=map.version
  assert.ok(map.image.data!.some((u:number)=>u>0))
  field.update(eye.set(8,0,0),'winter')
  assert.equal(field.uniforms.groundSeason.value,3)
  assert.equal(map.version,version)
  field.update(eye.set(12,0,0),'spring')
  assert.equal(map.version,version+1)
  assert.equal(field.uniforms.treeCentre.value.x,16)
})

function patch(kind:number,y:number){
  const geometry=new T.BufferGeometry()
  const pos=Int16Array.from([-300,y,-300,300,y,-300,-300,y,300,300,y,-300,300,y,300,-300,y,300])
  geometry.setAttribute('position',new T.BufferAttribute(pos,3))
  geometry.setAttribute('ink',new T.BufferAttribute(Uint8Array.from([...ink(kind),...ink(kind)]),4,true))
  const mesh=new T.Mesh(geometry)
  mesh.scale.setScalar(.01)
  return mesh
}

test('botany / a streamed Blender floor masks tufts, but a raised deck and unmarked faces do not',()=>{
  const data=sample()
  const eye=new T.Vector3(0,1,0),grid=new GrassGrid(data,16,.28)
  const soil=patch(4,99)
  const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4())
  const plants=new T.InstancedBufferAttribute(new Float32Array(1024),4)
  let reads=0
  Object.assign(data,{layers:{},triangles:({z}:{z:number})=>{
    reads++
    return Float32Array.from(patch(5,z).geometry.getAttribute('position').array,v=>v*.01)
  }})
  const count=()=>{
    grid.reset(eye)
    grid.sample(soil)
    grid.finish()
    return grid.collect(plants,frustum,eye)
  }
  const patchRow={key:'paving',x:0,z:420,offset:0,length:2,kind:'site-floor',layer:'district',support:true}
  const n=count()
  assert.ok(n>100)
  data.pages.set(0,[patchRow,{...patchRow,z:101,support:false}])
  assert.equal(count(),n)
  const ground={...patchRow,z:101}
  data.pages.set(0,[ground])
  data.pages.set(-1,[ground])
  assert.equal(count(),0)
  assert.equal(count(),0)
  assert.equal(reads,2)
  data.pages.clear()
  assert.equal(count(),n)
})

test('botany / finer paving covers grass in either arrival order, even with no road graph',()=>{
  const grid=new GrassGrid(sample(),16,.28)
  const eye=new T.Vector3(0,1,0)
  const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4())
  const plants=new T.InstancedBufferAttribute(new Float32Array(1024),4)
  const soil=patch(4,99),paving=patch(5,101)
  const count=(...pieces:T.Mesh[])=>{
    grid.reset(eye)
    for(const part of pieces)grid.sample(part,part!==soil)
    grid.finish()
    return grid.collect(plants,frustum,eye)
  }
  const n=count(soil)
  assert.ok(n>100)
  assert.equal(count(soil,paving),0)
  assert.equal(count(paving,soil),0)
  for(const kind of [88,89,90]){
    assert.equal(count(soil,patch(kind,103)),0,'Registered paving '+kind)
    assert.equal(count(patch(kind,103),soil),0)
    assert.equal(count(soil,patch(kind,410)),n,'Elevated slab')
  }
  assert.equal(count(patch(7,100)),0)
  assert.equal(count(soil,patch(0,420)),n)
  const before=plants.array.slice()
  assert.equal(count(soil),n)
  assert.deepEqual(plants.array,before)
  assert.equal(count(),0)
})

test('botany / blade count, plaza paths and moving sightline stay bounded',()=>{
  for(const [compact,faces] of [[true,18],[false,27]] as const){
    const g=tuft(compact)
    assert.equal(g.index!.count,faces*3)
    assert.ok(g.index!.array.every(i=>i<g.attributes.position.count))
  }
  for(const [x,z] of [[97,467],[102,466],[105,466],[124.02,456],[154,493],[146.5,505]])assert.equal(lawnHeight(x,z),undefined)
  assert.equal(lawnHeight(104.3,458.3),.09)
})

test('botany / only a complete local soil fan can move, even across mixed paint and split pages',()=>{
  const corners=[[0,66,0],[0,66,200],[200,66,200],[200,66,0]]
  const ring=(y:number)=>corners.flatMap((c,i)=>[100,y,100,...c,...corners[(i+1)%4]])
  const paint=(n:number)=>Array.from({length:n},(_,i)=>[...ink(i%2?4:7)]).flat()
  const fit=(a:number[],b:number[])=>drape(sample(),Int16Array.from(a),Uint8Array.from(b),0,0,0,.01,0).position
  const raw=ring(66),colours=paint(4)
  assert.deepEqual([...fit(raw,colours)],ring(120))
  // One overlaid triangle protects all occurrences of its centre corner,
  // without blocking the inward correction of a high fan.
  const covered=(y:number)=>[...drape(sample(),Int16Array.from(ring(y)),
    Uint8Array.from(colours),0,0,0,.01,0,[1]).position]
  assert.deepEqual(covered(66),ring(66))
  assert.deepEqual(covered(150),ring(120))
  for(const split of [9,18,27]){
    assert.deepEqual([...fit(raw.slice(0,split),colours.slice(0,split/9*12))],raw.slice(0,split))
    assert.deepEqual([...fit(raw.slice(split),colours.slice(split/9*12))],raw.slice(split))
  }
  assert.deepEqual([...fit(raw,[...paint(3),...ink(0)])],raw)
  const contact=[...raw,100,66,100,100,200,100,200,85,200]
  assert.deepEqual([...fit(contact,[...colours,...ink(0)])],contact)
  // Two stacked rings at the same XZ (a thin curb) must stay distinct.
  const stacked=[...raw,...ring(67)]
  assert.deepEqual([...fit(stacked,paint(8))],stacked)
})

test('botany / a tilted support sends the matching slope per tuft and a flat patch clears it',()=>{
  const height=(x:number,z:number)=>1+.47*x-.31*z
  const data=Object.assign(sample(),{height})
  const field=new GrassGrid(data,16,.28),soil=patch(4,100)
  const pos=soil.geometry.getAttribute('position')
  for(let i=0;i<pos.count;i++)pos.setY(i,Math.round(100*height(.01*pos.getX(i),.01*pos.getZ(i))))
  const eye=new T.Vector3(0,1,0),view=new T.Frustum().setFromProjectionMatrix(new T.Matrix4())
  const out=new T.InstancedBufferAttribute(new Float32Array(256*4),4)
  const grade=new T.InstancedBufferAttribute(new Int8Array(256*2),2,true)
  field.reset(eye)
  field.sample(soil)
  field.finish()
  const count=field.collect(out,view,eye,grade)
  assert.ok(count>70)
  assert.equal(grade.updateRanges[0].count,2*count)
  for(let i=0;i<count;i++){
    assert.ok(Math.abs(height(out.getX(i),out.getZ(i))-out.getY(i))<1e-6)
    assert.ok(Math.abs(.47-grade.getX(i))<.004&&Math.abs(-.31-grade.getY(i))<.004)
  }
  for(const compact of [false,true]){
    const g=tuft(compact),p=g.attributes.position
    let blades=0
    for(let i=0;i<p.count;i++){
      if(g.attributes.uv.getY(i)===1)blades++
      if(p.getY(i)!==0)continue
      // Bound quantisation error at the largest growth scale, for any
      // orientation of the tuft. Tangent continuity ends at a triangle edge.
      const r=Math.hypot(p.getX(i),p.getZ(i))*1.31
      assert.ok(r<rootInset)
      assert.ok(r*Math.SQRT2*.5/127<.0012)
    }
    assert.equal(blades,compact?10:17)
  }
  field.reset(eye)
  field.sample(soil)
  field.landscape(()=>1)
  field.finish()
  const next=field.collect(out,view,eye,grade)
  assert.ok(next>70)
  assert.ok(grade.array.subarray(0,next*2).every(x=>x===0))
})

test('botany / short turf uses a single repeatable 64 KiB channel with mipmaps',()=>{
  const field=new ShadeField(sample(),false),other=new ShadeField(sample(),true)
  const tex=field.uniforms.turf.value
  assert.equal(tex.format,T.RedFormat)
  assert.equal(tex.wrapS,T.RepeatWrapping)
  assert.equal(tex.wrapT,T.RepeatWrapping)
  assert.equal(tex.generateMipmaps,true)
  const data=tex.image.data!
  assert.equal(data.byteLength,65536)
  assert.deepEqual(data,other.uniforms.turf.value.image.data)
  let sum=0
  for(const x of data)sum+=x
  assert.ok(Math.abs(sum/data.length/255-.385)<.01)
})

test('botany / separate plazas, aprons and treads own their footprint even before the GLB loads',()=>{
  const eye=new T.Vector3(0,1,0),view=new T.Frustum().setFromProjectionMatrix(new T.Matrix4())
  const soil=patch(4,100),out=new T.InstancedBufferAttribute(new Float32Array(256*4),4)
  const read=(kind:string,y:number,support=true)=>{
    const row={layer:'survey',kind,support}
    const data=Object.assign(sample(),{
      layers:{},pages:new Map([[0,[row]]]),
      triangles:()=>Float32Array.of(-3,y,-3,3,y,-3,-3,y,3, 3,y,-3,3,y,3,-3,y,3),
    })
    const grid=new GrassGrid(data,16,.28)
    grid.reset(eye)
    grid.sample(soil)
    grid.finish()
    return grid.collect(out,view,eye)
  }
  const meadow=read('survey-lawn',1)
  assert.ok(meadow>60)
  for(const kind of ['survey-floor','hsreal-east-paving','hsreal-west-apron','hsreal-east-steps','taishan-entry-parking']){
    assert.equal(read(kind,1.06),0,kind)
    assert.equal(read(kind,3.1),meadow)
    assert.equal(read(kind,1.04,false),meadow)
  }
})

test('botany / the foot of a blade clears a hard edge, while overhead decks keep the lawn below',()=>{
  const grid=new GrassGrid(sample(),16,.28),out=new T.InstancedBufferAttribute(new Float32Array(256*4),4)
  const eye=new T.Vector3(0,1,0),view=new T.Frustum().setFromProjectionMatrix(new T.Matrix4())
  const paving=patch(5,103),soil=patch(4,100)
  paving.position.x=3
  function read(){
    grid.reset(eye)
    grid.sample(soil)
    grid.sample(paving,true)
    grid.finish()
    return grid.collect(out,view,eye)
  }
  const count=read()
  assert.ok(count>30)
  for(let i=0;i<count;i++)assert.ok(out.getX(i)<-rootInset)
  paving.position.y=3
  const all=read()
  assert.ok(all>count*2)
  assert.ok(Array.from({length:all},(_,i)=>out.getX(i)).some(x=>x<0&&x>-rootInset))
})

test('botany / no cover work on a track with no roots, a new patch still receives its mask',()=>{
  let queries=0,reads=0
  const data=Object.assign(sample(),{layers:{},height:()=>{queries++;return 1},triangles:()=>{
    reads++
    return Float32Array.from(patch(5,100).geometry.attributes.position.array,v=>v*.01)
  }})
  const row={key:'tile',kind:'site-floor',layer:'district',x:0,z:0,support:true,length:2,offset:0}
  data.pages.set(0,[row])
  const grid=new GrassGrid(data,16,.28),eye=new T.Vector3(0,1,0)
  const out=new T.InstancedBufferAttribute(new Float32Array(1024),4)
  const f=new T.Frustum().setFromProjectionMatrix(new T.Matrix4())
  grid.reset(eye)
  for(let i=0;i<12;i++)grid.sample(patch(5,395),i%2===0)
  grid.finish()
  assert.equal(reads,0)
  assert.equal(queries,0)
  assert.equal(grid.collect(out,f,eye),0)
  const meadow=patch(4,100)
  grid.reset(eye)
  grid.sample(meadow)
  grid.finish()
  assert.equal(reads,1)
  assert.equal(grid.collect(out,f,eye),0)
  data.pages.clear()
  grid.reset(eye)
  grid.sample(meadow)
  grid.finish()
  assert(grid.collect(out,f,eye)>100)
})

test('botany / a procedural lawn owns its roots even if there are no natural tufts',()=>{
  const grid=new GrassGrid(sample(),16,.28)
  const out=new T.InstancedBufferAttribute(new Float32Array(1024),4)
  const f=new T.Frustum().setFromProjectionMatrix(new T.Matrix4()),eye=new T.Vector3(0,1,0)
  grid.reset(eye)
  grid.sample(patch(5,101),true)
  grid.landscape(()=>1)
  grid.finish()
  assert(grid.collect(out,f,eye)>100)
})
