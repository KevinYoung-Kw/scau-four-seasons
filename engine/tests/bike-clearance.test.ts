// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {driveLane,driver,witness} from '../scripts/qa/cabin-lane'
import {collectionBike} from '../src/view/vehicle/collection'
import {designs} from '../scripts/qa/vehicle-designs'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {dist} from '../src/kernel/math'
import {ready} from '../src/kernel/physics'
import {HZ} from '../src/kernel/protocol'
import {pedalPose} from '../src/systems/riding'
import {bikeSection} from '../src/systems/tyreSection'

await ready()
const bikes=designs(compile(loadSources('campus'),'campus').entities).filter(e=>e.ride&&!e.ride.cabin&&!e.ride.cart)
assert(bikes.length>0)

for(const bike of bikes){
  const s=bike.ride!,asset=bike.view!.asset??bike.id
  test(asset+' / wheels and the lower fork stay inside the authored sections',async()=>{
    const scene=bike.view?.kind==='collectionBike'?collectionBike():
      (await new GLTFLoader().parseAsync(Uint8Array.from(gunzipSync(readFileSync('public/models/'+asset+'.glb.gz'))).buffer,'')).scene
    scene.updateMatrixWorld(true)
    const {below,bands,frontHalfWidth}=s.clearance!
    for(const i of [0,1]){
      const node=scene.getObjectByName(i?'RearWheel':'FrontWheel')!
      const box=new T.Box3().setFromObject(node,true),pivot=node.getWorldPosition(new T.Vector3())
      const {width,offsetX}=s.tyres![i]
      assert(Math.abs(box.max.x-box.min.x-width)<.00005)
      assert(Math.abs((box.min.x+box.max.x)*.5-pivot.x-offsetX)<.00005)
      assert(pivot.distanceTo(new T.Vector3(...(i?s.rearHub!:s.frontHub!)))<.00005)
      // The original arc remains authoritative at a central rolling contact.
      assert(!bikeSection(s,!i,0,0,0,0,[0,-s.wheelRadius,0]))
      const section=bikeSection(s,!i,0,0,0,0,[s.wheelRadius,0,0])!
      assert(Math.abs((section.shape.halfHeight+section.shape.borderRadius)*2-width)<1e-8)
    }
    // Include triangles spanning the height or longitudinal boundary, even
    // when none of their individual vertices are inside both limits.
    let extent=0
    scene.traverse(node=>{
      if(!(node instanceof T.Mesh))return
      const g=node.geometry,attr=g.getAttribute('position')
      const at=(i:number)=>new T.Vector3().fromBufferAttribute(attr,g.index?.getX(i)??i).applyMatrix4(node.matrixWorld)
      for(let i=0;i<(g.index?.count??attr.count);i+=3){
        const a=at(i),b=at(i+1),c=at(i+2)
        if(Math.min(a.z,b.z,c.z)>bands[0][0]||Math.min(a.y,b.y,c.y)>below)continue
        extent=Math.max(extent,Math.abs(a.x),Math.abs(b.x),Math.abs(c.x))
      }
    })
    assert(extent>0&&extent<frontHalfWidth!,String(extent))
    if(s.pedals)for(const side of [-1,1] as const)for(let n=0;n<64;n++){
      const {point}=pedalPose(s.pedals,side,n*Math.PI/32)
      const half=bands.filter(([z])=>z<=point[2]).at(-1)?.[1]??frontHalfWidth!
      assert(Math.abs(point[0])<half)
    }
  })

  test(asset+' / ride beside a 24 cm curb, then verify a full-size obstruction still contacts the frame',()=>{
    for(const height of [.24,1.2]){
      const w=driveLane(bike,{obstacle:'shoulder',degrees:0,dir:1,gap:.285,height})
      try{
        const v=w.state.vehicles[driver]
        let hit=false
        for(let step=0;step<HZ*8&&v.odometer<20;step++){
          const events=w.step(),now=witness(w)
          assert(dist(now.p,w.actor.p)<.0001&&w.actor.riding===driver)
          if(height<1){
            assert(!now.collision&&!v.axles?.air&&Math.abs(now.p[1]-.003)<.001)
            assert(!events.some(e=>['vehicle.scraped','vehicle.impact','actor.blocked'].includes(e.type)))
          }
          if(events.some(e=>e.target==='lane.shoulder'&&['actor.blocked','vehicle.scraped'].includes(e.type))){
            hit=true;break
          }
        }
        if(height<1)assert(v.odometer>=20&&v.speed>5)
        else assert(hit)
      }finally{w.dispose()}
    }
  })

  test(asset+' / shallow angles stay mobile on the left and right in either direction',()=>{
    for(const dir of [1,-1] as const)for(const side of [-1,1] as const){
      const w=driveLane(bike,{dir,side,degrees:5})
      try{
        let touch=0
        for(let step=1;step<HZ*8;step++){
          const batch=w.step(),now=witness(w)
          assert(!batch.some(e=>['actor.blocked','actor.recovered','vehicle.impact'].includes(e.type)))
          assert(!now.collision&&dir*now.speed>0&&dist(now.p,w.actor.p)<.0001)
          if(!touch&&batch.some(e=>e.type==='vehicle.scraped'&&e.target==='lane.wall'))touch=step
          if(touch&&step>touch+HZ)break
        }
        assert(touch>0)
      }finally{w.dispose()}
    }
  })

  test(asset+' / turn clear after a low scrape, climb a diagonal lip, brake on a direct post hit',()=>{
    for(const [degrees,height,obstacle] of [[7,.245,'curb'],[7,.38,'curb'],[45,.38,'curb'],[90,2,'post']] as const){
      const w=driveLane(bike,{dir:1,degrees,height,obstacle})
      try{
        let first=0,verified=false
        for(let step=1;step<=HZ*8;step++){
          const batch=w.step(),now=witness(w)
          assert(!now.collision&&dist(now.p,w.actor.p)<.0001&&w.actor.riding===driver)
          const event=(type:string)=>batch.some(e=>e.type===type&&e.target==='lane.'+obstacle)
          if(obstacle==='post'){
            if(event('vehicle.impact')){
              assert.equal(now.speed,0)
              verified=true;break
            }
            continue
          }
          assert(!event('vehicle.impact')&&!event('actor.blocked')&&now.speed>0)
          if(degrees===45){
            if(now.metres>22){verified=true;break}
            continue
          }
          // At the shallower lip a narrow fork can clear the edge with both
          // wheels. Require a complete climb in that case. The taller lip
          // must still exercise a real scrape and the steering escape below.
          if(height===.245&&!first&&now.metres>22){
            assert(Math.abs(now.p[1]-(height+.003))<.005&&now.speed>5)
            verified=true;break
          }
          if(!first&&event('vehicle.scraped'))first=step
          if(!first)continue
          if(step===first+HZ)w.request({type:'move',forward:1,right:-1},'player')
          if(step===first+HZ*2){
            assert(now.speed>5)
            verified=true;break
          }
        }
        assert(verified,asset+' '+obstacle+' '+degrees+'° '+height)
      }finally{w.dispose()}
    }
  })

  test(asset+' / unwind the fork after reverse steering beside a post without forcing the bars through it',()=>{
    for(const side of [-1,1] as const){
      const w=driveLane(bike,{dir:-1,side,degrees:30,obstacle:'post'})
      try{
        const check=()=>{
          const events=w.step(),now=witness(w)
          assert(!now.collision&&dist(now.p,w.actor.p)<.0001&&w.actor.riding===driver)
          assert(!events.some(e=>e.type==='actor.recovered'||e.type==='command.rejected'))
          return events
        }
        let first=0
        for(let step=1;step<8*HZ;step++){
          if(check().some(e=>e.type==='vehicle.scraped'&&e.target==='lane.post')){first=step;break}
        }
        assert(first)
        for(let i=0;i<HZ;i++)check()
        w.request({type:'move',forward:-1,right:side},'player')
        for(let i=0;i<HZ;i++)check()
        const before=witness(w)
        if(before.speed!==0)continue
        const stopped=w.save()
        w.request({type:'move',forward:0,right:0},'player')
        for(let i=0;i<HZ;i++)check()
        assert(Math.abs(w.state.vehicles[driver].steer)<.001)
        assert.equal(witness(w).metres,before.metres)
        for(const forward of [1,-1]){
          w.load(stopped)
          w.request({type:'move',forward,right:0},'player')
          for(let i=0;i<HZ;i++)check()
          assert(witness(w).metres>before.metres+.5)
        }
      }finally{w.dispose()}
    }
  })
}

test('an optional two-wheel profile cannot put a tyre beyond the bars',()=>{
  const bad=structuredClone(bikes[0])
  bad.ride!.tyres![1].offsetX+=3
  assert.throws(()=>driveLane(bad,{degrees:0,dir:1}),/vehicle-fit/)
})
