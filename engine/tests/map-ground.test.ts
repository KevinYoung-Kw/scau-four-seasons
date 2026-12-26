// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import type {Vec} from '../src/content/schema'
import {surfaceFor} from '../src/content/surface'
import {WaterField} from '../src/content/water'
import {mapGround} from '../src/adapters/mapGround'
import {treePoint} from '../src/adapters/treeIdentity'
import {pick} from '../src/view/pick'
import {families,family} from '../src/view/botany/forms'

const def=compile(loadSources('campus'),'campus')
const s=surfaceFor(def)!,trees=s.trees
function query(input:object){
  const q=mapGround(def,{schema:1,...input})
  assert.ok(q.available)
  return q
}
const root=(i:number):Vec=>[trees[i],trees[i+1],trees[i+2]]
const treeID=([x,,z]:Vec)=>'ground.tree.'+Math.round(x*10)+'.'+Math.round(z*10)

test('ground / unique decimetre roots survive page order and resolve to actual trunk triangles',()=>{
  const count=def.entities.length,keys=new Set<string>()
  for(let i=0;i<trees.length;i+=6){
    const point=root(i),key=treeID(point)
    keys.add(key)
    assert.deepEqual(treePoint(s,key),point,key)
  }
  assert.equal(keys.size,s.shape.trees+s.saplings.length)
  const census=query({kind:'tree',limit:1})
  assert.equal(census.counts.surveyTrees,16537)
  assert.equal(census.counts.plantedTrees,s.saplings.length)
  assert.equal(census.counts.managedTrees,50)
  assert.equal(census.counts.siteTrees,16)
  assert.equal(census.counts.siteCrowns,5)
  assert.equal(census.total,keys.size+50+16+5)
  assert.equal(census.origin.contact.sha256,def.atlas!.contact.sha256)
  assert.equal(census.items.length,1)
  const page=query({kind:'tree',limit:2,cursor:census.next})
  assert.notEqual(page.items[0].id,census.items[0].id)
  assert.throws(()=>query({kind:'water',cursor:census.next}),/stale-cursor/)
  const a=query({id:treeID(root(0))}).items[0]
  assert.equal(a.material,'wood')
  assert.ok(a.collision)
  const nearest=query({id:a.collision.id,point:a.p})
  assert.equal(nearest.items[0].id,a.id)
  const tile=s.forest.get(s.cell(trees[0],trees[2]))!
  assert.equal(nearest.total,tile.length)
  for(const item of nearest.items){
    const i=tile[item.collision!.firstFace!/16]
    assert.equal(item.id,treeID(root(i)))
    assert.equal(query({id:item.id}).total,1)
  }
  assert.equal(def.entities.length,count)
  assert.ok(!def.index[a.id])
  census.origin.contact.sha256='changed'
  assert.notEqual(def.atlas!.contact.sha256,'changed')
})

// Run the real Three raycaster and picker with the forest batch contract.
// Rotate both parent and instance; hit a different draw slot for each LOD.
function draw(p:Vec,code:number,band:number,dynamic=true){
  const camera=new T.PerspectiveCamera(55,1,.01,20),scene=new T.Scene()
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),band+1)
  mesh.name='五山 · '+families[family(code)]+' '+band
  mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array((band+1)*3),3)
  if(dynamic)mesh.instanceColor.setUsage(T.DynamicDrawUsage)
  mesh.instanceColor.setXYZ(band,code,.26,12)
  mesh.position.set(p[0]-2,p[1],p[2]);mesh.rotation.y=Math.PI/2
  mesh.setMatrixAt(band,new T.Matrix4().makeRotationY(.74).scale(new T.Vector3(1,2,.6)).setPosition(0,0,2))
  scene.add(mesh);scene.updateMatrixWorld()
  camera.position.set(p[0]+.03,p[1]+.2,p[2]+4);camera.updateMatrixWorld()
  const view={camera,scene,player:{root:new T.Object3D()},bindings:new Map(),
    w:{def,defs:new Map(),seats:{byKey:new Map()},state:{tick:1}}}
  const hit=pick(view as unknown as Parameters<typeof pick>[0],.5,.5).hits[0]
  mesh.geometry.dispose();mesh.material.dispose();mesh.dispose()
  return hit
}

test('ground / a rotated, reordered pick round-trips across all nine survey variants and three detail bands',()=>{
  const seen=new Set<number>()
  for(let i=0;i<trees.length;i+=6){
    const code=trees[i+5]
    if(seen.has(code))continue
    seen.add(code)
    for(let band=0;band<3;band++){
      const p=root(i),hit=draw(p,code,band)
      assert.ok(hit.treeRoot)
      assert.equal(hit.treeContact,def.atlas!.contact.sha256)
      assert.equal(hit.treeCode,code)
      const q=query({hit})
      assert.equal(q.total,1)
      assert.equal(q.items[0].id,treeID(p))
    }
  }
  assert.equal(seen.size,9)
  const hit=draw(root(0),trees[5],0)
  assert.equal(query({hit:{...hit,treeContact:'old'}}).reason,'stale-tree-contact')
  assert.equal(query({hit:{...hit,treeCode:4}}).total,0)
  const old=draw(root(0),trees[5],0,false)
  assert.equal(old.treeRoot,undefined)
  assert.equal(query({hit:old}).reason,'tree-root-unavailable')
})

test('ground / pick each planted trunk at its real height, including the sloped arboretum',()=>{
  const hosts=def.entities.filter(e=>e.id.startsWith('grounds.grove-'))
  assert.equal(hosts.filter(e=>/^grounds\.grove-2\d\d$/.test(e.id)).length,26)
  let ridge=0,apron=0
  for(const e of hosts){
    assert(e.body?.shape==='box')
    const [x,y,z]=e.p,base=y-e.body.size[1]/2
    const index=Number(e.id.split('-')[1]),code=[0,1,3,0,3,1,0][index%7]
    const hit=draw([x,base-.006,z],code,index%3)
    const q=query({hit})
    assert.equal(q.total,1,e.id)
    assert.equal(q.items[0].id,e.id)
    assert.equal(q.items[0].collision?.id,e.id)
    assert(Math.abs(q.items[0].p![1]-(base-.006))<.0001)
    const soil=s.levels(x,z).find(l=>l.id.startsWith('surface.garden-ridge.'))
    if(soil){
      assert(Math.abs(soil.y-base)<.006,e.id)
      ridge++
    }else{
      assert(Math.abs(base-.1)<.001,e.id)
      apron++
    }
  }
  assert.deepEqual({ridge,apron},{ridge:37,apron:13})
  const old=draw([88.8,.094,456.5],1,2)
  assert.equal(query({hit:old}).reason,'tree-root-not-found')
})

test('ground / live finish channels and oriented fixed slabs also work where archived grid is cut out',()=>{
  for(const [x,z,material] of [[97,467,'stone'],[113,467,'grass'],[150,548,'wood']] as const){
    const q=query({kind:'ground',point:[x,.1,z]})
    assert.ok(q.probe!.terrain!.omitted)
    const layer=q.items.find(a=>a.collision!.id==='arena.floor')!
    assert.equal(layer.material,material)
    assert.equal(query({id:layer.id}).items[0].material,material)
  }
  for(const [x,material] of [[62,'grass'],[68,'solid'],[71,'stone'],[74,'grass']] as const){
    const q=query({xz:[x,467]})
    const floor=q.layers.find(a=>a.id.startsWith('surface.ground.'))!
    assert.equal(floor.material,material)
    assert.equal(query({id:floor.id}).sample,'page-example')
  }
  const entry=query({around:{center:'arena.point.north',radius:24}})
  assert.ok(entry.items.some(r=>r.kind==='road'))
  assert.ok(entry.items.some(r=>r.id.startsWith('grounds.grove-')))
  assert.equal(entry.probe!.nearest!.id,'arena.floor')
  const stack=query({kind:'ground',around:{center:'campus.xy.terrace',radius:8}})
  assert.ok(stack.total>=3)
  assert.equal(new Set(stack.items.map(q=>q.id)).size,stack.total)
  for(const a of stack.items)assert.deepEqual(query({id:a.id}).items[0].p,a.p)
  assert.equal(stack.probe!.nearest!.p[1],7.16)
})

test('ground / road centreline projections, linked bridges and real shore edges',()=>{
  const road=query({kind:'road',query:'永根路'})
  assert.ok(road.total>=2)
  const a=road.items[0],back=query({id:a.id,xz:a.xz}).items[0]
  assert.equal(back.distance,0)
  assert.equal(back.collision,undefined)
  const bridge=query({kind:'bridge'}).items[0]
  assert.ok(Array.isArray(bridge.links)&&bridge.links.length)
  assert.equal(query({id:bridge.links[0]}).items[0].kind,'road')
  const w=WaterField.for(def,s),b=w.bodies.find(b=>b.name==='西湖')!
  const [v,t,u]=b.faces[0],point=v.map((n,i)=>(n+t[i]+u[i])/3)
  const q=query({hit:{point,entity:b.id}})
  assert.equal(q.total,1)
  assert.equal(q.probe!.water!.id,b.id)
  assert.equal(q.items[0].distance,0)
  assert.equal(q.items[0].material,'water')
  const p=q.items[0].p!
  assert.equal(query({point:p,id:b.id}).items[0].distance,0)
  assert.equal(q.probe!.terrain!.bedY,Math.round(s.height(point[0],point[2],w.floor)*1e4)/1e4)
})

test('ground / no campus dependency, no out-of-bounds clamping or ambiguous locators',()=>{
  const workshop=compile(loadSources('workshop'),'workshop')
  assert.deepEqual(mapGround(workshop,{schema:1,xz:[0,0]}),{available:false,reason:'no-spatial-archive'})
  assert.equal(query({xz:[99000,99000]}).reason,'outside-survey')
  assert.throws(()=>query({around:{center:'unknown.id',radius:2}}),/not-spatial/)
  assert.throws(()=>query({point:[0,0,0],xz:[0,0]}),/multiple-ground-locators/)
  assert.throws(()=>query({limit:1e9}))
})

test('ground / prior site addresses follow the live row across pages without duplicating a trunk',()=>{
  let count=0,across=0
  for(const site of s.layers!.cuts!.sites)for(const [row,ox,,oz] of site.trees??[]){
    const p=root(6*row),old=treeID([ox/100,0,oz/100]),id=treeID(p)
    const previous=query({kind:'tree',id:old}),current=query({kind:'tree',id})
    assert.equal(previous.total,1,old)
    assert.deepEqual(previous.items,current.items)
    const item=previous.items[0]
    // The middle address of a twice-moved trunk is the one that was
    // published. All three coordinates still resolve to one live item.
    const stable=row===15976?'ground.tree.-11033.-3800':id
    if(row===15976){
      assert.equal(old,'ground.tree.-11033.-3850')
      assert.equal(id,'ground.tree.-11021.-3812')
      assert.deepEqual(query({kind:'tree',id:stable}).items,current.items)
    }
    assert.equal(item.id,stable)
    assert.equal((item.source as {row:number}).row,row)
    assert.equal(item.collision!.id,'surface.trunk.'+Math.floor(p[0]/32)+'.'+Math.floor(p[2]/32))
    if(id!==old)count++
    if(s.cell(p[0],p[2])!==s.cell(ox/100,oz/100)){
      const at=query({kind:'tree',around:{center:old,radius:.02}})
      assert.equal(at.total,1)
      assert.equal(at.items[0].id,stable)
      assert.equal(at.items[0].distance,0)
      across++
    }
  }
  assert.ok(count>0&&across>0)
  // The decimal address of this trunk rounds onto its neighbouring page.
  const key=treeID(root(10805*6))
  assert.equal(query({id:key}).total,1,key)
})
