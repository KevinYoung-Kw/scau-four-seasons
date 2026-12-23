// SPDX-License-Identifier: MIT
// Compare the original rolling mesh with its actual, accepted displacement.
// This oracle deliberately has no fork, steer or curvature equations.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {collectionBike} from '../src/view/vehicle/collection'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {ready} from '../src/kernel/physics'
import {HZ} from '../src/kernel/protocol'
import {rollingArc} from '../src/systems/riding'
import {driveLane,driver} from '../scripts/qa/cabin-lane'
import {designs} from '../scripts/qa/vehicle-designs'

await ready()
const campus=compile(loadSources('campus'),'campus')
const rigs=designs(campus.entities).filter(e=>!e.ride?.cart&&(!e.ride?.cabin||e.ride.cabin.trike))

test('a conventional vertical stem or an unarticulated author rig keeps the simple bicycle model',()=>{
  const s=rigs.find(e=>!e.ride?.cabin)!.ride!,h=s.frontHub!
  for(const angle of [-.578,-.2,0,.2,.578]){
    const upright={...s,steeringAxis:[0,2,0] as [number,number,number],steeringPivot:h}
    for(const ride of [upright,{...s,steeringPivot:undefined},{...s,frontHub:undefined}]){
      const arc=rollingArc(ride,angle,0)
      assert(Math.abs(arc.curvature-Math.tan(angle)/s.wheelbase)<1e-12)
      assert(Math.abs(arc.ratio-1/Math.cos(angle))<1e-12)
    }
  }
})

for(const e of rigs)test(e.id+' / forward, reverse and stationary lock match the rendered wheel plane and odometer',async t=>{
  const s=e.ride!,name=e.view!.asset??e.id
  async function model(){
    if(e.view?.kind==='collectionBike')return collectionBike()
    const loader=new GLTFLoader().register(()=>({name:'WS_bike',loadMaterial:async()=>new T.MeshBasicMaterial({side:T.DoubleSide})}))
    const raw=Uint8Array.from(gunzipSync(readFileSync('public/models/'+name+'.glb.gz'))).buffer
    return (await loader.parseAsync(raw,'')).scene
  }
  const scene=await model()
  const wheel=scene.getObjectByName('FrontWheel')!,fork=scene.getObjectByName('Steering')!
  const axis=new T.Vector3(...s.steeringAxis).normalize(),offset=new T.Vector3(...e.view!.offset!)
  let degrees=0,error=0,sideways=0
  for(const speed of [1.5,3,4,6,-2,0])for(const turn of [-1,1]){
    const w=driveLane(e,{degrees:90,dir:1,distance:68}),v=w.state.vehicles[driver]
    try{
      const forward=speed>=0?Math.min(1,speed/s.maxSpeed):Math.max(-1,speed/(s.cabin?4.3:s.pedals?1.41:2.15))
      w.run({type:'move',forward,right:turn},'player')
      w.advance(320)
      assert(v.steer*turn<0&&Math.abs(v.steer)<=(s.cabin?.trike?.61801:.57801))
      assert.equal(Math.sign(v.speed),Math.sign(speed))
      const rest=wheel.position.clone()
      const sample=()=>{
        scene.quaternion.fromArray(w.physics.q(driver))
        scene.position.fromArray(w.position(driver)).add(offset.clone().applyQuaternion(scene.quaternion))
        fork.quaternion.setFromAxisAngle(axis,v.steer)
        if(s.cabin?.trike)wheel.position.set(0,v.springs?.[0]??0,0).applyAxisAngle(axis,-v.steer).add(rest)
        wheel.rotation.x=-v.frontTravel/(s.frontRadius??s.wheelRadius)
        scene.updateMatrixWorld(true)
        return {p:wheel.getWorldPosition(new T.Vector3()),axle:new T.Vector3(1,0,0).transformDirection(wheel.matrixWorld).setY(0).normalize(),angle:wheel.rotation.x}
      }
      let prev=sample()
      for(let i=0;i<82;i++){
        w.step()
        const next=sample(),d=next.p.clone().sub(prev.p)
        const spin=(prev.angle-next.angle)*(s.frontRadius??s.wheelRadius)
        const side=Math.abs(d.dot(prev.axle.add(next.axle).normalize()))
        if(speed){
          assert(d.length()>1/HZ)
          degrees=Math.max(degrees,Math.asin(Math.min(1,side/d.length()))*180/Math.PI)
          sideways=Math.max(sideways,side*HZ)
          error=Math.max(error,Math.abs(d.length()-Math.sign(speed)*spin)*HZ)
        }else assert(spin===0&&d.length()<1e-6)
        prev=next
      }
    }finally{w.dispose()}
  }
  t.diagnostic(JSON.stringify({name,degrees,transverseMetresPerSecond:sideways,odometryMetresPerSecond:error}))
  assert(degrees<.01&&sideways<.0006&&error<.0007)
})
