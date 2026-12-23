// SPDX-License-Identifier: MIT
import test from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {clearance,measureClearance} from '../scripts/blender/clearance'
import {collectionBike} from '../src/view/vehicle/collection'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {designs} from '../scripts/qa/vehicle-designs'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {createAvatar} from '../src/view/avatar'
import {attachStand} from '../src/view/vehicle'
import {forkPoint,controls,advanceAxles,toVehicle,vehicleQ} from '../src/systems/riding'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {DT,rest,type Vehicle} from '../src/kernel/protocol'
import {dist,vadd,forward} from '../src/kernel/math'
import type {Vec} from '../src/content/schema'

const campus=compile(loadSources('campus'),'campus')
// Step-through frames share a fork and saddle. Cabins have separate
// wheel arcs and off-axis seating checked in cabin.test.ts.
const models=designs(campus.entities).filter(e=>!e.ride?.cabin&&!e.ride?.cart)
const raw=(key:string)=>Uint8Array.from(gunzipSync(readFileSync('public/models/'+key))).buffer

await ready()
for(const bike of models){
  const s=bike.ride!,id=bike.id
  test(id+' / hands, knees and boot soles track the actual steer and deck',()=>{
    const a=createAvatar(raw('player.bin.gz'))
    let maxGap=0
    try{
      for(let i=-20;i<=20;i++){
        const steer=.029*i
        const mirror=([x,y,z]:Vec):Vec=>[-x,y,z]
        const grips=[forkPoint(s,mirror(s.grip),steer),forkPoint(s,s.grip,steer)]
        a.update({action:'ride',dt:DT,time:i*DT,speed:3,strafe:0,charge:0,release:0,still:0,side:1,
          grounded:true,vertical:0,steer,pitch:0,carry:null,held:null,
          ride:{seat:s.seat,leftRest:mirror(s.foot),rightRest:s.foot,leftGrip:grips[0],rightGrip:grips[1]}})
        for(const side of [-1,1]){
          const k=side<0?'L':'R',ankle=a.rig[`foot${k}`].position
          const aim=new T.Vector3(-Math.sin(steer),-.22,-Math.cos(steer)).normalize()
          const palm=a.rig[`hand${k}`].position.clone().addScaledVector(aim,.071)
          palm.y-=.039
          maxGap=Math.max(maxGap,dist(palm.toArray(),grips[side<0?0:1]))
          assert(dist([ankle.x,ankle.y-.108,ankle.z-.076],[side*s.foot[0],s.foot[1],s.foot[2]])<.006)
          assert(a.rig[`knee${k}`].position.z<-.053)
        }
      }
      assert(maxGap<.018,`Largest grip gap ${maxGap} m`)
    }finally{a.dispose()}
  })
  test(id+' / rear axle rolls on its arc, curved travel separates both wheel counters',()=>{
    const p:Vec=[1,.12,-2],yaw=.8,pitch=.155,roll=-.108
    const local:Vec=[.15,.68,-.31]
    const body=new T.Vector3(...local).applyQuaternion(new T.Quaternion(...vehicleQ(yaw,pitch,roll)))
    assert(dist(body.toArray(),toVehicle(local,yaw,pitch,roll))<1e-6)
    const r=s.rearHub![2],R=3.88
    for(const change of [-.056,.051]){
      const next=advanceAxles(s,p,yaw,0,R*change,change)
      const before=vadd(p,forward(yaw),-r),after=vadd(next.p,forward(next.yaw),-r)
      assert(Math.abs(dist(before,after)-Math.abs(2*R*Math.sin(change/2)))<1e-6)
    }
    const w=new World(campus)
    try{
      w.advance(5);w.run({type:'summon',id});w.run({type:'ride',id});w.advance(w.actor.transition!.duration+2)
      assert.equal(w.actor.riding,id)
      const v=w.state.vehicles[id]
      const low={...rest(),right:.98}
      w.run({type:'move',...low})
      const first=v.steer
      w.advance(25);assert(v.steer<-.5&&v.roll===0)
      // The critically damped fork reaches 8.027% of each rig's own
      // lock on the first 90 Hz step. Compare travel, not a fixed angle.
      const t=42*DT
      assert(Math.abs(first/v.steer-(1-(1+t)*Math.exp(-t)))<1e-6)
      w.run({type:'move',...low,forward:.68});w.advance(71)
      assert(v.frontTravel>v.wheelTravel*1.07&&v.roll<-.05)
      w.run({type:'move',...rest(),brake:true});w.advance(70)
      assert(Math.abs(v.steer)<.001&&v.speed===0&&!v.roll&&v.support===1)
      const steady:Vehicle={...v,speed:s.maxSpeed}
      const next=controls(steady,s,{...low,forward:1})
      assert(Math.abs(next.lateral)<5.5)
      // An accepted legacy pose at the old stop must stay loadable
      // even when it carries outward momentum into the next tick.
      const legacy={...v,steer:.62,steerRate:15},left={...rest(),right:-1}
      const atStop=controls(legacy,s,left)
      assert.equal(atStop.steer,.62);assert.equal(atStop.steerRate,0)
      const unwinding=controls({...legacy,...atStop},s,left)
      assert(unwinding.steer<.62&&unwinding.steer>.61&&unwinding.steerRate<0)
    }finally{w.dispose()}
  })
}

test('articulated centre stand clears the ground while moving and preserves source triangles',async()=>{
  const e=models.find(e=>e.ride?.stand)!,s=e.ride!.stand!
  const loader=new GLTFLoader().register(()=>({name:'WS_bike',loadMaterial:async()=>new T.MeshBasicMaterial({side:T.DoubleSide})}))
  const {scene}=await loader.parseAsync(raw(e.view!.asset+'.glb.gz'),'')
  const base=scene.getObjectByName(s.node) as T.Mesh
  const before=base.geometry.index!.count
  const update=attachStand(scene,s)
  const feet=scene.getObjectByName('StandFeet') as T.Mesh
  assert.equal(before,base.geometry.index!.count+feet.geometry.index!.count)
  const height=()=>{
    scene.updateMatrixWorld()
    const p=new T.Vector3(),v=feet.geometry.getAttribute('position')
    let y=Infinity
    for(const i of feet.geometry.index!.array)y=Math.min(y,feet.localToWorld(p.fromBufferAttribute(v,i)).y)
    return y
  }
  const w=new World(campus)
  try{
    update(w.actor,e.id);assert(Math.abs(height())<.001)
    w.advance(4);w.run({type:'summon',id:e.id});w.run({type:'ride',id:e.id});w.advance(w.actor.transition!.duration+2)
    update(w.actor,e.id);assert(height()>.088)
    w.run({type:'dismount'});w.advance(w.actor.transition!.duration+2)
    update(w.actor,e.id);assert(Math.abs(height())<.001)
  }finally{w.dispose()}
})


for(const model of models)test(model.id+' / lower tail envelope is reproducible from the mounted model',async()=>{
  const ride=model.ride!
  const profile=model.view?.kind==='collectionBike'?measureClearance(collectionBike(),ride):
    await clearance(raw(model.view!.asset+'.glb.gz'),ride)
  assert.deepEqual(profile,ride.clearance)
})
