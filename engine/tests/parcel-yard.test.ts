// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import type {Vec} from '../src/content/schema'
import {dist,plane,vadd} from '../src/kernel/math'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {pilot} from '../src/systems/cabin'
import {toVehicle,vehicleBody,vehicleQ} from '../src/systems/riding'
import {insideCabin,roofLift} from '../src/view/vehicle/chase'
import {preParcel} from './fixtures/preGarage'

await ready()
const campus=compile(loadSources('campus'),'campus')
const old='96c5f6c35c11ea550d6215beafaf99e7a3d7d0adab8f9d0c6266e2a6051060fb'
const truck='fleet.parcel42'
test('Parcel yard / posted step, directory and real loading bay lead to one drivable truck',()=>{
  const w=new World(campus,true)
  try{
    const access=w.defs.get(truck)!.ride!.access!
    assert.deepEqual(access.entry,w.defs.get('huashan.bay')!.p)
    assert.deepEqual(access.stand,w.defs.get('huashan.driver')!.p)
    w.run({type:'travel',id:'huashan.driver'})
    w.advance(24)
    assert.equal(w.focus()?.id,truck)
    w.run({type:'use'})
    w.advance(w.actor.transition!.duration+8)
    assert.equal(w.actor.riding,truck)
    const from=w.position(truck)
    w.run({type:'move',forward:1,right:0})
    w.advance(94)
    w.run({type:'move',forward:1,right:1})
    w.advance(70)
    assert(plane(w.position(truck),from)>3)
    assert(w.state.vehicles[truck].yaw<-.11)
  }finally{w.dispose()}
})

test('Parcel yard / keep the same horizontal position on replaced ground, never on the canopy',()=>{
  const w=new World(campus,true)
  try{
    for(const [id,y] of [['huashan.driver',3.726],['huashan.sorting',3.408],
      ['huashan.apron',4.644],['huashan.shedwalk',5.1]] as const){
      const data=preParcel(w.save()),[x,h,z]=w.defs.get(id)!.p
      data.version=data.compatibility=old
      data.state.actor.p=[x,y,z];data.state.lastSafe.p=[x,y,z]
      w.resume(data)
      assert(plane(w.actor.p,[x,h,z])<.02,id)
      assert(Math.abs(w.actor.p[1]-h)<.075,id)
      assert(w.physics.canStand(w.actor.p),id)
      w.advance(25)
      assert(Math.abs(w.actor.p[1]-h)<.075,id)
    }
  }finally{w.dispose()}
})

test('Parcel yard / riders keep their ride, clear the new van and settle without falling six metres',()=>{
  const id='fleet.blue'
  for(const [foot,expect] of [
    [[-1027,5.13,-355.5],[-1027,-1.55,-355.5]],
    [[-994.74,3.46,-287],[-990.46,.23,-290.34]]
  ] as [Vec,Vec][]){
    const w=new World(campus,true)
    try{
      w.advance(24)
      for(const type of ['summon','ride'] as const)w.run({type,id},'agent')
      w.advance(w.actor.transition!.duration+4)
      assert.equal(w.actor.riding,id)
      const data=preParcel(w.save()),v=data.state.vehicles[id],r=w.defs.get(id)!.ride!
      data.version=data.compatibility=old
      const yaw=v.yaw=Math.PI/2
      v.pitch=v.roll=0
      data.objects[id].p=vehicleBody(foot,r,yaw,0)
      data.objects[id].q=vehicleQ(yaw,0)
      data.state.actor.p=pilot(foot,r,v)
      const before=structuredClone(data)
      w.resume(data)
      assert.deepEqual(data,before)
      assert.equal(w.actor.riding,id)
      assert(dist(w.actor.p,expect)<.13)
      const start=w.actor.p
      w.advance(100)
      assert(dist(w.actor.p,start)<.12)
      assert.equal(w.actor.riding,id)
    }finally{w.dispose()}
  }
})

test('Cabin camera / use actual overhang on a bank, ease out below a clear sky',()=>{
  const size:Vec=[2.11,3.4,5.995],center:Vec=[-994.741,1.932,-287.1175]
  for(const yaw of [0,1.3,3.1,-1.8]){
    const v={yaw,pitch:.21,roll:-.18}
    const inside=(p:Vec)=>insideCabin(vadd(center,toVehicle(p,yaw,v.pitch,v.roll)),center,size,v)
    assert(inside([-.042,1.592,2.713]))
    assert(!inside([0,2.05,2.71]))
    assert(!inside([1.34,.1,0]))
    assert(!inside([0,.91,3.28]))
  }
  const raised=roofLift(size,1.19,3.1,-.37,0,1/60)
  assert(raised>.38&&raised<.6)
  const release=roofLift(size,1.19,11,-.37,raised,1/60)
  assert(release>raised*.8&&release<raised)
  assert.equal(roofLift(size,1.19,11,-.37,0,1/60),0)
  assert.equal(roofLift(size,.15,3.1,-.37,0,1/60),0)
})
