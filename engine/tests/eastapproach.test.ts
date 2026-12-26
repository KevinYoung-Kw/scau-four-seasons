// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {modelRegions} from '../scripts/campus/model-regions'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {surfaceFor} from '../src/content/surface'
import {humpHeight,nearHump,speedHumpsFor} from '../src/content/speedHumps'
import {dist,look,plane} from '../src/kernel/math'
import type {Cmd} from '../src/kernel/protocol'
import type {Vec} from '../src/content/schema'
import {AutoDrive} from '../src/systems/autodrive'
import {driver} from '../scripts/qa/path-driver'
import {footSpace} from '../src/systems/transfer'
import {World} from '../src/kernel/world'
import {ready} from '../src/kernel/physics'
import {modelLamps,type StreetLamp} from '../src/view/lighting/streetSources'

const campus=compile(loadSources('campus'),'campus')
const s=surfaceFor(campus)!
const owner='district.eastapproach.street'

test('Zijing east / one streamed assembly retires only the previous paint and lamp kit',()=>{
  const cut=s.layers!.cuts!.all.find(c=>c.asset==='eastapproach')!
  assert.equal(cut.sha256,campus.models.eastapproach.sha256)
  assert.equal(cut.grid.length,0)
  assert.equal(cut.render.flatMap(c=>c.drop).reduce((n,[,k])=>n+k,0),206+3*192+132)
  assert.equal(cut.physical.flatMap(c=>c.drop).reduce((n,[,k])=>n+k,0),128)
  assert.equal(cut.trees!.length,25)
  assert.equal(cut.saplings!.filter(r=>r[6]>0).length,42)
  assert.equal(s.saplings.filter(r=>r.asset===cut.asset).length,197)
  const mounts=modelRegions(campus)!.filter(m=>m.asset===cut.asset)
  assert.equal(mounts.length,1)
  assert.equal(mounts[0].entity,owner)
  assert.equal(mounts[0].sha256,cut.sha256)
})

test('Zijing east / preserve lettering and road paint, illuminate only the sixteen GLB lenses',async()=>{
  const raw=gunzipSync(readFileSync('public/models/eastapproach.glb.gz'))
  const loader=new GLTFLoader().register(()=>({name:'no_browser_images',loadTexture:async()=>new T.Texture()}))
  const {scene}=await loader.parseAsync(Uint8Array.from(raw).buffer,'')
  scene.position.fromArray(campus.entities.find(e=>e.id===owner)!.p)
  const preserved:string[]=[]
  let cost=0
  scene.traverse(o=>{
    if(!(o instanceof T.Mesh)||!o.userData.keepSurface)return
    preserved.push(o.name)
    cost+=o.geometry.index.count/3
  })
  assert.deepEqual(preserved.sort(),['0_paint','0_slope','1_paint','2_paint'].map(n=>'eastapproach_'+n))
  assert(cost<11000,'keep the full detail flag off the small furniture and railings')
  for(const layer of ['sign','display','gilding']){
    const hints=scene.getObjectByName('eastapproach_0_'+layer)!.userData
    assert(hints.keepGlyphs&&hints.siteZone==='sign')
  }
  const lights:StreetLamp[]=[]
  modelLamps(scene,l=>lights.push(l))
  assert.equal(new Set(lights.map(l=>l.ref)).size,16)
  assert.equal(lights.length,16)
  for(const l of lights){
    assert(l.x>=559&&l.x<=784&&l.y-s.roadHeight(l.x,l.z)>5.5)
    assert.equal(l.role,l.z<481?2:-2)
  }
})

test('Zijing east / only the two raised tables affect wheels, including both ramps',()=>{
  const humps=speedHumpsFor(campus)
  for(const x of [628,746.8]){
    const hump=nearHump(humps,x,481,.03)!
    assert.equal(hump.id,'surface.hump.zijing-east.'+x)
    assert(hump.existingArt)
    assert.equal(humpHeight(hump,x,481),.036)
    for(const direction of [1,-1]){
      assert(Math.abs(humpHeight(hump,x+direction*1.175,481)-.018)<1e-6)
      assert.equal(humpHeight(hump,x+direction*1.41,481),0)
    }
    assert.equal(humpHeight(hump,x,486),0)
  }
  for(const x of [656,715,773.5])assert.equal(nearHump(humps,x,481,.3),undefined)
})

test('Zijing east / actual footways, planters, wall and gantry keep the carriageway clear',async()=>{
  await ready()
  const w=new World(campus),ph=w.physics
  try{
    for(const key of ['gantry','crossing']){
      const id='district.eastapproach.'+key
      assert(w.run({type:'travel',id}).some(e=>e.type==='actor.travelled'))
      w.advance(25)
      assert(w.actor.grounded&&dist(w.actor.p,w.defs.get(id)!.p)<.04)
      assert(ph.support(w.actor.p,.14,.2)?.id.startsWith('surface.eastapproach-walk.'))
    }
    function cast(x:number,z:number,dz:number,dy=0){
      const y=s.roadHeight(x,z)+.4
      ph.refresh([x,y,z]);ph.ensure([x,y,z])
      return ph.cast([x,y,z],[x,y+dy,z+dz],.035,['player'],true)
    }
    assert(cast(592.2,483,1.5)?.id.startsWith('surface.eastapproach-wood.'))
    assert(cast(588.64,475,-2)?.id.startsWith('surface.eastapproach-steel.'))
    assert(cast(640,473.3,-2)?.id.startsWith('surface.eastapproach-wall.'))
    const over=cast(588.7,478,0,6)!
    assert(over.id.startsWith('surface.eastapproach-steel.'))
    assert(over.distance+.4>4.08&&over.distance+.4<4.36)
  }finally{w.dispose()}
})

test('Zijing east / walk over the kerb and past the terrace return to the old pool stair',async()=>{
  await ready()
  const w=new World(campus,true)
  try{
    const nav=w.space.navigation
    const start=[...w.actor.p] as typeof w.actor.p
    for(const id of ['district.eastapproach.gantry','district.eastpool.deck']){
      const link=nav.corridors.get(id)!
      for(const mode of ['walk','ride'] as const){
        const route=nav.to(id,start,mode)
        assert.ok(route.reachable&&!route.approach&&route.via.includes(link.id),id)
      }
      const path=link.points
      if(id==='district.eastpool.deck')assert.deepEqual(path[0],w.defs.get('district.eastpool.entry')!.p)
      for(const points of [path,[...path].reverse()]){
        w.run({type:'debug.pose',p:points[0],yaw:look(points[0],points[1])},'debug')
        w.advance(15)
        assert.ok(footSpace(w.physics,points[0]),id)
        driver(w,'',(cmd,ticks)=>{
          w.request(cmd,'agent')
          for(let i=0;i<ticks;i++)for(const e of w.step()){
            // Stair nosings in the old pool can briefly register a touch.
            // The new return and kerb must not obstruct either direction.
            if(e.type==='actor.blocked'&&e.target?.startsWith('surface.taishan-eastpool-'))continue
            assert.ok(!['actor.blocked','actor.recovered','command.rejected'].includes(e.type),JSON.stringify(e))
          }
        }).walk(points)
        assert.ok(w.actor.grounded&&dist(w.actor.p,points.at(-1)!)<.2,id)
      }
    }
  }finally{w.dispose()}
})

for(const [id,x,z,dest] of [
  ['fleet.so7',547,482,'district.eastapproach.crossing'],
  ['fleet.so7',764,480,'district.eastapproach.gantry'],
  ['fleet.yellow',546,485.6,'district.eastapproach.gantry'],
  ['fleet.yellow',627,475.85,'campus.zijing']
] as const)test('Zijing east / drive, dismount and walk from '+id+' to '+dest,async()=>{
  await ready()
  const w=new World(campus,true),a=w.actor,drive=new AutoDrive()
  const go=(cmd:Cmd,ticks=1)=>{
    w.request(cmd,'agent')
    for(let i=0;i<ticks;i++)for(const e of w.step())
      if(['actor.blocked','actor.recovered','vehicle.scraped','vehicle.impact','transfer.cancelled','command.rejected'].includes(e.type))
        assert.fail(JSON.stringify(e))
  }
  try{
    const goal=w.position(dest),start:Vec=[x,s.roads!.upper(x,z)??s.roadHeight(x,z),z]
    go({type:'visit',p:start,yaw:look(start,goal)},14)
    go({type:'summon',id},10)
    go({type:'ride',id})
    go({type:'move',forward:0,right:0},a.transition!.duration+13)
    go({type:'mark',id:dest},2)
    const plan=w.space.route({id:dest},'ride')
    assert(plan.reachable&&plan.allowed)
    assert.equal(!!plan.parking,id==='fleet.so7')
    assert.equal(drive.start(w,a.destination),undefined)
    for(let tick=0;drive.active&&tick<6500;tick++){
      const input=drive.sample(w,a.destination,false)
      if(input)go({type:'move',...input})
    }
    assert(!drive.active&&a.riding===id&&Math.abs(w.state.vehicles[id].speed)<.02)
    assert(plane(a.p,plan.parking??goal)<1.6)
    go({type:'dismount'})
    go({type:'move',forward:0,right:0},a.transition!.duration+4)
    const walk=w.space.route({id:dest},'walk')
    assert(!a.riding&&walk.reachable&&!walk.parking)
    // A bike across a waypoint used to send walkers to the far end
    // of the bridge, or back through the same bike on the signed path.
    assert(walk.distance<(plan.parking?24:6))
    driver(w,id,go).walk(walk.points)
    assert(a.grounded&&plane(a.p,goal)<(walk.approach?1.15:.2))
    assert(w.space.progress(walk).arrived)
  }finally{w.dispose()}
})
