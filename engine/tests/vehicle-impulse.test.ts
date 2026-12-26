// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {trafficFixture,trafficTrial} from '../scripts/qa/traffic'
import {World} from '../src/kernel/world'
import {replay} from '../src/kernel/replay'
import {plane,wave} from '../src/kernel/math'
import {vehicleDirectory} from '../src/systems/vehicleDirectory'

test('traffic / a direct hit transfers momentum once. Mass governs response and source links are observable',()=>{
  const direct=trafficTrial()
  const push=direct.events.filter(e=>e.type==='vehicle.displaced')
  assert.equal(push.length,1)
  const fact=push[0],impact=direct.events.find(e=>e.type==='vehicle.impact')!
  assert.equal(fact.cause,impact.id)
  assert.equal(fact.origin,'physics');assert.equal(fact.target,'driver');assert.equal(fact.subject,'target')
  assert.equal(fact.data?.mass,46);assert.equal(fact.data?.sourceMass,102)
  assert.equal(direct.events.find(e=>e.type==='vehicle.parked')?.cause,fact.id)
  assert.ok(direct.travel>5&&direct.travel<10&&Math.abs(direct.yaw)<1e-6)
  const heavy=trafficTrial('blue','sedan')
  assert.ok(heavy.travel<.06)
  const short=trafficTrial('cycle','coach')
  assert.ok(short.travel<.002)
  assert.ok(trafficTrial('sedan','blue',0,0,true).travel<.19)
  assert.ok(trafficTrial('blue','blue',0,0,false,-1).travel>.15)
  assert.ok(trafficTrial('blue','blue',0,0,false,1,true).onward>.5)
})

test('traffic / slides across a stationary axle, rotates around offset impacts, saves mid-contact and replays',()=>{
  for(const x of [0,.46]){
    const {w,def}=trafficFixture('coach','sedan',x,Math.PI/2),copy=new World(def)
    try{
      const start=w.position('target'),t=w.state.vehicles.target
      for(let i=0;i<300&&!t.coast;i++)w.step()
      const slide=t.coast?.slide
      assert.ok(slide&&slide.z<-.5&&slide.source==='driver')
      if(!x)assert.ok(Math.abs(t.speed)<.001)
      else assert.ok(Math.abs(slide.spin)>.82)
      const row=vehicleDirectory(w)().items.find(v=>v.id==='target')!
      assert.equal(row.state,'coasting')
      assert.deepEqual(row.slide,slide);row.slide!.x=90
      assert.ok(Math.abs(slide.x)<1)
      const save=w.save()
      for(const patch of [{source:'ground'},{source:'target'},{extra:1},{spin:Infinity},{x:63,z:63}]){
        const bad=structuredClone(save)
        Object.assign(bad.state.vehicles.target.coast!.slide!,patch)
        assert.throws(()=>w.load(bad),/invalid-vehicle/)
        assert.deepEqual(w.save(),save)
      }
      copy.load(save)
      for(const sim of [copy,w]){
        sim.run({type:'move',forward:0,right:0,brake:true},'player')
        sim.advance(275)
        assert.equal(sim.state.vehicles.target.coast,undefined)
      }
      assert.ok(plane(w.position('target'),copy.position('target'))<.0001)
      assert.ok(plane(w.position('target'),start)>.7)
      assert.ok(Math.abs(t.yaw-copy.state.vehicles.target.yaw)<1e-6)
      if(!x)assert.ok(Math.abs(t.wheelTravel)<.001&&t.odometer>1.7)
      else assert.ok(Math.abs(wave(t.yaw-Math.PI/2))>.12)
      assert.deepEqual(replay(def,w.recording).snapshot,w.save())
    }finally{copy.dispose();w.dispose()}
  }
})

test('traffic / reversing with a segmented boot moves a bike away instead of trapping it in a second impact',()=>{
  const reverse=trafficTrial('sedan','blue',0,0,false,-1)
  assert.ok(reverse.travel>1)
  assert.equal(reverse.events.filter(e=>e.type==='vehicle.displaced').length,1)
  assert.ok(!reverse.events.some(e=>e.type==='vehicle.impact'&&e.subject==='target'&&e.target==='driver'))
})
