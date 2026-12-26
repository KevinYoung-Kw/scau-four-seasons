// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {BoxGeometry,DoubleSide,InstancedBufferAttribute,InstancedMesh,Mesh,MeshStandardMaterial,Object3D,PerspectiveCamera,Scene} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import assert from 'node:assert/strict'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {surfaceFor} from '../src/content/surface'
import type {Entity,Vec} from '../src/content/schema'
import {dist,plane} from '../src/kernel/math'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {vehicleFoot} from '../src/systems/riding'
import depot from '../content/vehicles/depot.json'
import {FleetViews,parkedBikes} from '../src/view/vehicle/fleet'
import {chassis} from '../src/view/vehicle/models'
import {preDepot} from './fixtures/preGarage'

await ready()
const def=compile(loadSources('campus'),'campus')
const before='e0ffa0b116415714b02be54fc9e5c85657a60048f88b5e1a16ab09eff23a0230'
const s=surfaceFor(def)!
const canopy='fleet.depot.canopy'

test('Huashan depot / no conflicting contacts under the mouth or through the old parking slab',()=>{
  // 8.2 m flared throat onto Huashan Road. Test both sides of every
  // surveyed vertex including the endpoints, not just the route centre.
  for(let i=0;i<=16;i++){
    const x=-963.87806955-6.65978112*i/16,z=-297.02034314-5.06729889*i/16
    const heights=[-.11,-.025,0,.025,.11].map(d=>{
      const hits=s.levels(x-d*.60552744,z+d*.79582443).filter(h=>h.id.includes('hsreal-lower-paving'))
      assert.equal(hits.length,1,'ambiguous paving at '+[i,d])
      return hits[0].y
    })
    assert(Math.max(...heights)-Math.min(...heights)<.026,'lip '+i)
  }
  const len=Math.hypot(17.17,10.705),dx=17.17/len,dz=10.705/len
  for(const side of [-1,1]){
    let prev:number|undefined
    for(let i=-8;i<=64;i++){
      const t=i/4,d=side*3
      const x=-949.895+dx*t-dz*d,z=-292.915+dz*t+dx*d
      const levels=s.levels(x,z).filter(h=>h.y>2.8&&h.y<5.1)
      assert(levels.length&&levels.length<=2,'doubled terrace '+[t,d])
      const y=Math.max(...levels.map(h=>h.y))
      assert(y<4.4&&y>3.07,'parking slab on roadway '+[t,d])
      if(prev!==undefined)assert(Math.abs(y-prev)<.049,'broken grade '+[t,d])
      prev=y
    }
  }
})

test('Huashan depot / 29 independent rides link to their marks, ceiling, gate and boarding space',()=>{
  const w=new World(def)
  try{
    const p=w.physics
    assert.equal(depot.units.length,29)
    assert.deepEqual(new Set(w.rides.filter(e=>e.tags?.includes('depot.parked')).map(e=>e.id)),
      new Set(depot.units.map(m=>m.id)))
    for(const [i,m] of depot.units.entries()){
      const e=w.defs.get(m.id)!
      assert.equal(e.view?.asset,m.asset)
      assert.equal(w.def.index[m.id].origin,'content/vehicles/depot.json#/units/'+i)
      assert(e.ride?.access&&w.state.vehicles[m.id])
      p.refresh(e.p);p.ensure(e.p)
      const approach=e.ride.access.stand
      assert(approach&&p.canStand(approach),m.id+' boarding space')
      assert(plane(m.origin.p as Vec,e.p)<1.34,m.id+' drift')
    }
    const pos:Vec=[-990.4,1.8,-295.49]
    p.refresh(pos);p.ensure(pos);w.advance(2)
    const hit=p.castCamera(pos,[-987.4,4.74,-303.26],.185,['player',canopy],true)
    assert(hit?.id.startsWith('surface.hsreal-east-rail.')&&hit.distance<5.6,'stair pier')
    assert(w.defs.get(canopy)!.ride!.cabin!.canopy)
    assert.equal(p.sections(canopy)?.length,12,'canopy ribs and moving tailgate')
  }finally{w.dispose()}
})

test('Huashan depot / each double-sided canvas strip has just one skin in both GLBs',async()=>{
  const e=def.entities.find(v=>v.id===canopy)!,roof=e.ride!.cabin!.canopy!
  const loader=new GLTFLoader()
  const skins=[]
  for(const key of [e.view!.asset!,e.view!.detailAsset!]){
    const raw=gunzipSync(readFileSync('public/'+def.models[key].path))
    const {scene}=await loader.parseAsync(Uint8Array.from(raw).buffer,'')
    const frame=scene.getObjectByName('Frame')
    assert(frame instanceof Mesh&&frame.material instanceof MeshStandardMaterial)
    assert.equal(frame.material.side,DoubleSide)
    const g=frame.geometry,idx=g.index!,p=g.attributes.position,n=g.attributes.normal
    const triangles=[],normals=new Map<number,number[]>()
    let covered=0
    for(let i=0;i<idx.count;i+=3){
      const ids=[idx.getX(i),idx.getX(i+1),idx.getX(i+2)]
      const z=ids.map(j=>p.getZ(j))
      if(!ids.every(j=>p.getY(j)>1.92)||Math.max(...z)-Math.min(...z)<1.32||
        !z.every(v=>Math.min(Math.abs(v-roof.front),Math.abs(v-roof.rear))<1e-5))continue
      const x=ids.map(j=>p.getX(j))
      // Both 19 mm valance caps also span the full length of the hood.
      if(Math.max(...x.map(Math.abs))>.55401)continue
      for(const j of ids){
        const normal=[n.getX(j),n.getY(j),n.getZ(j)]
        assert(normal[1]>.9,'inverted cloth')
        if(normals.has(p.getX(j)))assert.deepEqual(normals.get(p.getX(j)),normal,'broken normal at strip')
        normals.set(p.getX(j),normal)
      }
      covered+=Math.abs((x[1]-x[0])*(z[2]-z[0])-(x[2]-x[0])*(z[1]-z[0]))/2
      triangles.push(ids.map(j=>[p.getX(j),p.getY(j),p.getZ(j)]))
    }
    assert.equal(triangles.length,20,key)
    assert.equal(normals.size,11)
    assert(Math.abs(covered-1.108*(roof.rear-roof.front))<1e-5,'missing or doubled cloth')
    skins.push(triangles)
  }
  assert.deepEqual(skins[0],skins[1])
})

function legacy(w:World){
  const data=preDepot(w.save())
  data.compatibility=data.version=before
  return data
}
test('Huashan depot / a returning person or an old parked scooter keeps a newly occupied mark',()=>{
  for(const player of [false,true]){
    const w=new World(def)
    try{
      const old=legacy(w),key='fleet.blue',mark='fleet.depot.west-20'
      const foot:Vec=[-997.359985,.242112,-285.380005]
      if(player){
        old.state.actor.p=foot
        old.state.lastSafe.p=[...foot]
      }else{
        Object.assign(old.objects[key],{p:[foot[0],.8195325,foot[2]],q:[0,0,0,1]})
        Object.assign(old.state.vehicles[key],{yaw:0,pitch:0,roll:0,lastUsed:old.state.tick})
      }
      const source=structuredClone(old)
      assert.equal(w.resume(old),'upgrade')
      assert.deepEqual(source,old)
      assert(dist(w.position(key),old.objects[key].p)<.001)
      if(player)assert(plane(foot,w.actor.p)<.001)
      const delta=plane(w.position(mark),w.defs.get(mark)!.p)
      assert(delta>.4&&delta<2.26,'only the new bay can yield: '+delta)
      const copy=w.save();w.load(copy);w.advance(5)
      if(player)assert(plane(foot,w.actor.p)<.02)
    }finally{w.dispose()}
  }
})

test('Huashan depot / resurvey settles tyres on the same column and retains the room behind the wall',()=>{
  const w=new World(def)
  try{
    const old=legacy(w),id='fleet.cycle'
    // f95618f: a bicycle parked on the former 4.41 m terrace.
    Object.assign(old.objects[id],{p:[-948.605957,4.96397877,-287.044037],q:[0,-.874375701,0,.485249579]})
    Object.assign(old.state.vehicles[id],{yaw:-2.128295504,pitch:0,roll:0,lastUsed:old.state.tick})
    const damage=Array.from({length:12},(_,i)=>7+13*i)
    old.state.vehicles[id].damage=[...damage]
    const room:Vec=[-946.764587,4.342109,-282.125]
    old.state.actor.p=[...room]
    old.state.lastSafe.p=[...room]
    const original=structuredClone(old)
    assert.equal(w.resume(old),'upgrade')
    assert.deepEqual(old,original)
    const v=w.state.vehicles[id]
    assert.deepEqual(v.damage,damage)
    assert.equal(w.state.vehicles['fleet.depot.west-01'].damage,undefined)
    const foot=vehicleFoot(w.position(id),w.defs.get(id)!.ride!,v.yaw,v.pitch,v.roll)
    assert(plane(foot,old.objects[id].p)<.001)
    assert(Math.abs(foot[1]-3.904)<.016)
    assert.equal(w.state.vehicles[id].yaw,old.state.vehicles[id].yaw)
    w.advance(12)
    assert(w.actor.grounded&&dist(w.actor.p,room)<.025)
  }finally{w.dispose()}
  const copy=new World(def)
  try{
    const slab=legacy(copy)
    slab.state.actor.p=[-948.294189,4.4221,-286.967529]
    slab.state.lastSafe.p=[...slab.state.actor.p]
    assert.equal(copy.resume(slab),'upgrade')
    assert(plane(copy.actor.p,slab.state.actor.p)<.001&&copy.actor.p[1]<3.99)
  }finally{copy.dispose()}
})

test('Huashan depot / a parked bike has one identity through culling, promotion, summoning and restore',async()=>{
  const w=new World(def)
  try{
    const scene=new Scene(),source=new Map<string,Object3D>(),bays=parkedBikes(w)
    const bindings=new Map<string,{e:Entity;mesh:Object3D}>()
    const id='fleet.depot.west-01',e=w.defs.get(id)!
    assert.equal(bays.size,28)
    assert(!bays.has(canopy))
    assert(!parkedBikes(w,new Set([id])).has(id),'duplicate WSP unit')
    for(const {view} of bays.values()){
      const key=view!.asset!
      if(source.has(key))continue
      const raw=gunzipSync(readFileSync('public/'+def.models[key].path))
      const glb=await new GLTFLoader().parseAsync(Uint8Array.from(raw).buffer,'')
      source.set(key,glb.scene)
    }
    const helmetGeometry=new BoxGeometry(.2,.2,.2)
    helmetGeometry.morphAttributes.position=[helmetGeometry.attributes.position.clone()]
    const helmet=new Mesh(helmetGeometry,new MeshStandardMaterial())
    helmet.name='FoldedHelmet';helmet.morphTargetInfluences![0]=1
    const fleet=new FleetViews(w,bindings,scene,source,{},4,
      ()=>{throw Error('a new bay cannot mask a WSP vehicle')},
      e=>({e,mesh:chassis(source.get(e.view!.asset!)!)}),bays,(_,frame)=>frame.add(helmet.clone()))
    const cam=new PerspectiveCamera(68,1.45,.055,300)
    function project(eye:Vec,target:Vec){
      cam.position.fromArray(eye);cam.lookAt(...target);cam.updateMatrixWorld()
      fleet.update(w.state,eye)
      fleet.project(cam)
      const slots=new Set<string>()
      scene.traverseVisible(m=>{
        if(!(m instanceof InstancedMesh))return
        const ids=m.userData.vehicles as string[]
        assert.equal(ids.length,m.count)
        for(const name of ids){
          assert(bays.has(name)&&!bindings.has(name),'duplicate '+name)
          slots.add(name)
        }
      })
      assert.equal(slots.size,fleet.metrics.visibleBays)
      assert.equal(bindings.size+fleet.metrics.parked,bays.size)
      return slots
    }
    w.run({type:'travel',id:'huashan.grade'});w.advance(22)
    const start=w.save(),far:Vec=[-1001,36,-291],center:Vec=[-1001,0,-291]
    assert.equal(project(far,center).size+bindings.size,bays.size)
    assert(!bindings.has(id))
    const checkDent=(cells:number[])=>{
      let helmets=0,panels=0
      scene.traverseVisible(m=>{
        if(!(m instanceof InstancedMesh))return
        const ids=m.userData.vehicles as string[],i=ids.indexOf(id)
        if(i<0)return
        if(m.name==='Parked.FoldedHelmet'){
          helmets++
          assert.equal(m.geometry,helmetGeometry)
          assert.equal(m.material,helmet.material)
          assert.equal(m.geometry.getAttribute('wsFront'),undefined)
          const probe=helmet.clone();probe.morphTargetInfluences![0]=0
          m.getMorphAt(i,probe)
          assert.equal(probe.morphTargetInfluences![0],1)
        }else{
          panels++
          for(const [j,key] of ['wsFront','wsRear','wsLeft','wsRight'].entries()){
            const attr:unknown=m.geometry.getAttribute(key)
            assert(attr instanceof InstancedBufferAttribute&&attr.normalized)
            for(let k=0;k<ids.length;k++)
              assert.deepEqual(Array.from(attr.array.slice(3*k,3*k+3)),k===i?cells.slice(3*j,3*j+3):[0,0,0])
          }
        }
        // The prior projection may already have cached a bound.
        assert.equal(m.boundingSphere,null)
        m.computeBoundingSphere()
      })
      assert.equal(helmets,1)
      assert(panels>0)
    }
    const clear=Array<number>(12).fill(0),pattern=clear.map((_,i)=>i*11+1)
    checkDent(clear)
    const bent=structuredClone(start);bent.state.vehicles[id].damage=pattern
    w.load(bent)
    assert(project(far,center).has(id))
    checkDent(pattern)
    w.load(start)
    assert(project(far,center).has(id))
    checkDent(clear)
    // One rotation without a physics tick must drop the old instance list.
    assert.equal(project(far,[-1001,70,-291]).size,0)
    assert(project(far,center).has(id))
    const near:Vec=[e.p[0],e.p[1]+.4,e.p[2]-1.8]
    assert(!project(near,e.p).has(id)&&bindings.has(id))
    assert(project(far,center).has(id)&&!bindings.has(id))
    w.run({type:'summon',id});w.advance(24)
    assert(dist(w.position(id),w.actor.p)<5)
    assert(!project(far,center).has(id)&&bindings.has(id))
    w.run({type:'use'})
    assert.equal(w.actor.transition?.host,id)
    w.advance(w.actor.transition!.duration+2)
    assert.equal(w.actor.riding,id)
    assert(!project(far,center).has(id)&&bindings.has(id))
    w.load(start)
    assert(project(far,center).has(id)&&!bindings.has(id))
  }finally{w.dispose()}
})
