// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import type {Vec,WorldDef} from '../src/content/schema'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import type {ContactPage,ContactRow,SurfaceData} from '../src/content/surface'
import {RoadRefinement} from '../src/content/roadRefinement'
import {StreetPosts,streetFaces,type StreetPost} from '../src/content/streetFixtures'
import {Relief,type GradedPart} from '../src/content/relief'
import {gradeParts} from '../src/view/grounds/gradedParts'
import {registerModel,modelHit} from '../src/view/modelSource'
import vergeProbes from '../scripts/inspection/sitefit/verge-probes.json'

const sha256='f'.repeat(64)

test('street / actual footing stays close to the rendered verge on both sides of the turnout',async()=>{
  await ready()
  const w=new World(compile(loadSources('campus'),'campus'),true)
  try{
    const p=w.physics,s=p.stream!.data
    const block=s.layers!.relief!.fan('7997b193e9d3e16b',5)!
    assert.equal(block[2],4717)
    const triangles:T.Triangle[]=[]
    for(const [i,,patch] of block[7]){
      if(![0,1,2,4,6,7,8,9,47,60,61,64,65].includes(i))continue
      // Int16 local millimetres in the signed WSP frame.
      const point=(j:number)=>new T.Vector3(-1081+patch[j]*.001,-3+patch[j+1]*.001,-361+patch[j+2]*.001)
      for(let j=0;j<patch.length;j+=9)triangles.push(new T.Triangle(point(j),point(j+3),point(j+6)))
    }
    const ray=new T.Ray(new T.Vector3(),new T.Vector3(0,-1,0)),hit=new T.Vector3()
    assert.equal(vergeProbes.length,16)
    w.run({type:'weather',mode:'clear',seconds:0})
    w.run({type:'cycle',pace:'paused'})
    w.advance(32)
    for(const [x,z] of vergeProbes){
      const foot:Vec=[x,s.height(x,z)+.016,z]
      p.refresh(foot)
      p.ensure(foot)
      assert(!w.run({type:'visit',p:foot,yaw:0}).some(e=>e.type==='command.rejected'))
      w.advance(20)
      const [u,y,v]=w.actor.p
      assert(w.actor.grounded&&!w.actor.water&&Math.hypot(x-u,z-v)<.05)
      ray.origin.set(u,y+2,v)
      let highest=-Infinity
      for(const {a,b,c} of triangles){
        if(ray.intersectTriangle(a,b,c,false,hit))highest=Math.max(highest,hit.y)
      }
      assert(Math.abs(y-highest)<.04,'verge offset at '+[u,y,v]+' vs '+highest)
    }
  }finally{w.dispose()}
})

test('street / the depot lamp clears the footway and remains one solid, pickable post',async()=>{
  await ready()
  const def=compile(loadSources('campus'),'campus'),w=new World(def,true)
  try{
    const p=w.physics,s=p.stream!.data,{spec,file}=s.layers!.relief!
    const edit=spec.graded!.find(g=>g.asset==='hscourts'&&g.lamp)!
    assert.deepEqual(edit.lamp,[1,-96450,464,-31170,114,-1,-157])
    const contact=spec.posts!.find(m=>m.asset===edit.asset&&m.post===1)!
    assert.deepEqual(contact.base,[-96336,471,-31327])
    const parents=spec.parents.map(([path,sha256])=>({path,sha256,bytes:1}))
    const wrong={...spec,posts:spec.posts!.filter(p=>p!==contact)}
    assert.throws(()=>new Relief(wrong,file,new Uint8Array(spec.bytes),spec.navigation,parents),/Unbound graded lamp/)
    const raw=gunzipSync(readFileSync('public/'+def.models.hscourts.path))
    const loader=new GLTFLoader().register(()=>({name:'no_browser_images',loadTexture:async()=>new T.Texture()}))
    const glb=await loader.parseAsync(Uint8Array.from(raw).buffer,'')
    registerModel(edit.asset,glb,false)
    const mesh=glb.scene.getObjectByName(edit.part)
    assert(mesh instanceof T.Mesh)
    const original=mesh.geometry,old=original.getAttribute('position')
    const split=mesh.clone()
    split.geometry=original.clone()
    split.geometry.index!.setX(0,360)
    assert.throws(()=>gradeParts(split,edit.asset,edit.sha256,[edit]),/Shared lamp face/)
    assert.throws(()=>gradeParts(mesh,edit.asset,edit.sha256,[{...edit,lamp:[1,-96451,464,-31170,114,-1,-157]}]),/Changed lamp foot/)
    assert.equal(mesh.geometry,original)
    assert.equal(gradeParts(glb.scene,edit.asset,def.models.hscourts.sha256,spec.graded!),1)
    assert.equal(gradeParts(glb.scene,edit.asset,def.models.hscourts.sha256,spec.graded!),0)
    const now=mesh.geometry.getAttribute('position')
    assert.notEqual(now,old)
    assert.deepEqual(mesh.geometry.index!.array,original.index!.array)
    const index=mesh.geometry.index!,faceIndex=200,k=faceIndex*3
    const face={a:index.getX(k),b:index.getX(k+1),c:index.getX(k+2)}
    assert(face.a>=360&&face.a<720)
    const picked=modelHit(def,mesh,{faceIndex,face})
    assert.equal(picked?.glb.node,edit.part)
    assert.equal(picked?.glb.face,faceIndex)
    for(let i=0;i<old.count;i++){
      const moved=i>=360&&i<720
      assert.equal(now.getX(i),Math.fround(old.getX(i)+(moved?1.14:0)))
      assert.equal(now.getY(i),Math.fround(old.getY(i)-(moved ? .01 : 0)))
      assert.equal(now.getZ(i),Math.fround(old.getZ(i)-(moved?1.57:0)))
    }
    // Probe both the former obstructed path and the new base at chest height.
    const at:Vec=[-963.36,5.97,-313.27]
    p.refresh(at);p.ensure(at)
    assert(Math.abs(s.height(at[0],at[2])-4.777)<.001)
    assert.equal(p.cast([-965.3,5.97,-311.7],[-963.7,5.97,-311.7],.28,['player'],true),null)
    const hit=p.cast([-964.36,5.97,-313.27],[-962.36,5.97,-313.27],.05,['player'],true)
    assert(hit?.id===contact.page&&Math.abs(hit.distance-.82)<.02)
  }finally{w.dispose()}
})

test('street / revise an edge in both tiles without writing into the source grid',()=>{
  const wet=new Uint8Array(8)
  const s={cols:5,rows:5,shape:{tile:4,step:2},wet,omitted:()=>false} as unknown as SurfaceData
  // A half-metre knot on the join at x=4, z=3.
  const key=6*17+8
  const parent=new RoadRefinement(s,[[key,-5]])
  const {grade,change}=parent.revised(s,[[key,-5,8]])
  for(const [cell,u] of [[6,1],[7,0]]){
    assert.equal(parent.offset(cell,u,.5),-5)
    assert.equal(grade.offset(cell,u,.5),8)
    assert.equal(change.offset(cell,u,.5),13)
    assert.equal(grade.offset(cell,u,.25),0)
  }
  assert.throws(()=>grade.revised(s,[[key,-5,8]]),/no longer/)
  assert.throws(()=>parent.revised(s,[[key,-5,8],[key,-5,8]]),/Invalid road sample/)
  assert.throws(()=>parent.revised(s,[[8*17+8,0,8]]),/survey vertex/)
  wet[1]=1<<4
  assert.throws(()=>parent.revised(s,[[key,-5,8]]),/wet road/)
})

test('street / relocate the exact light fixture, including bounds, or reject a stale source',()=>{
  const page='surface.hsreal-lamp.-1.-1'
  const item:StreetPost={asset:'lanes',sha256,post:5,page,face:0,
    box:[-113,-8,-113,-87,562,-87],base:[36,0,-100]}
  const bounds:ContactRow=[-1,-1,'hsreal-lamp',0,-1.13,-1.13,-.87,-.87]
  const row:ContactPage={key:page,x:-1,z:-1,kind:'hsreal-lamp',offset:0,length:12,layer:'hsreal'}
  const original=Float32Array.from({length:36*3},(_,i)=>{
    const j=i%3
    return item.box[j+(((Math.floor(i/3)>>j)&1)?3:0)]*.01
  })
  const fixtures=new StreetPosts([item])
  assert.throws(()=>fixtures.verify(),/Missing street/)
  const prior=original.slice()
  const resized=fixtures.bind(bounds,row,()=>original)
  fixtures.verify()
  assert.deepEqual(original,prior)
  assert.deepEqual([resized[4],resized[5],resized[6],resized[7]].map(n=>Math.round(n*100)),[23,-113,49,-87])
  assert.equal(Math.round(streetFaces(row)![1]*100),0)
  assert.equal(streetFaces({...row}),undefined)
  assert.throws(()=>new StreetPosts([item,{...item,post:6}]),/Duplicate post/)
  assert.throws(()=>new StreetPosts([item]).bind(bounds,{...row,support:true},()=>prior),/non-walkable/)
  prior[6]+=.04
  assert.throws(()=>new StreetPosts([item]).bind(bounds,{...row},()=>prior),/Stale street post/)
})

function twin(){
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute([
    0,0,0,0,0,.02,.02,0,0, .02,0,0,0,0,.02,.02,0,.02
  ],3))
  g.setAttribute('normal',new T.Int8BufferAttribute(new Int8Array(18),3,true))
  g.setIndex([0,1,2,3,4,5])
  const m=new T.Mesh(g)
  m.name='ribbon'
  return m
}
const part:GradedPart={asset:'shore',part:'ribbon',vertices:6,sha256,rows:[]}

test('street / tiny banks keep unit normals and weld both UV copies only on their visible side',()=>{
  const lane=twin(),original=lane.geometry
  const edit:GradedPart={...part,bank:[2],rows:[[0,0,0,0,4]],
    weld:[[2,20,0,0,20004,5100,1],[3,20,0,0,20004,5100,1]]}
  gradeParts(lane,'shore',sha256,[edit])
  const p=lane.geometry.getAttribute('position'),n=lane.geometry.getAttribute('normal')
  assert.ok(n.normalized&&n.array instanceof Int8Array)
  const vec=(i:number)=>new T.Vector3().fromBufferAttribute(n,i)
  for(let i=0;i<6;i++){
    assert.ok(Math.abs(vec(i).length()-1)<.009)
    assert.ok(vec(i).y>.8)
  }
  assert.deepEqual(vec(2),vec(3))
  assert.deepEqual(vec(1),vec(4))
  assert.equal(p.getY(2),Math.fround(.0051))
  assert.equal(p.getY(2),p.getY(3))
  assert.equal(original.getAttribute('position').getY(2),0)
  const skirt=twin()
  skirt.geometry.setIndex([0,1,2,2,4,5])
  assert.throws(()=>gradeParts(skirt,'shore',sha256,[{...part,bank:[1]}]),/retaining skirt/)
  assert.throws(()=>gradeParts(twin(),'shore',sha256,[{...edit,weld:[[2,21,0,0,0,0,0]]}]),/Changed bank seam/)
})

test('street / retiring an isolated overlap keeps the next triangle pickable by its original face',()=>{
  const lane=twin(),before=lane.geometry
  const model={scene:new T.Group().add(lane),parser:{
    json:{nodes:[{name:lane.name,mesh:0}],meshes:[{primitives:[{}]}]},
    associations:new Map([[lane,{nodes:0,primitives:0}]])
  }}
  registerModel('shore',model as unknown as Parameters<typeof registerModel>[1],false)
  const edit:GradedPart={...part,retired:[1,2]}
  gradeParts(lane,'shore',sha256,[edit])
  assert.deepEqual([...lane.geometry.index!.array],[0,0,0,3,4,5])
  assert.deepEqual([...before.index!.array],[0,1,2,3,4,5])
  const def={models:{shore:{sha256,path:'shore.glb'}}} as unknown as WorldDef
  const hit=modelHit(def,lane,{faceIndex:1,face:{a:3,b:4,c:5}})
  assert.equal(hit?.glb.face,1)
  assert.equal(hit?.glb.node,'ribbon')
  const shared=twin()
  shared.geometry.setIndex([0,1,2,2,4,5])
  assert.throws(()=>gradeParts(shared,'shore',sha256,[edit]),/Shared road remnant/)
})
