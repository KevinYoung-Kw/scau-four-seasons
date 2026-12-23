// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {driveLane,driver,witness} from '../scripts/qa/cabin-lane'
import {designs} from '../scripts/qa/vehicle-designs'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {plane} from '../src/kernel/math'
import {ready} from '../src/kernel/physics'
import {replay} from '../src/kernel/replay'
import {World} from '../src/kernel/world'
import {vehicleBody} from '../src/systems/riding'
import {Garage} from '../src/ui/garage'
import type {View} from '../src/view/scene'

await ready()
const fleet=designs(compile(loadSources('campus'),'campus').entities)

test('recovery / keep the driver on a valid lower floor even with no parking available',t=>{
  const machine=fleet.find(e=>e.ride?.cabin)!
  const w=driveLane(machine,{dir:1,degrees:90,distance:4})
  t.after(()=>w.dispose())
  // The old fall detector compared against the elevation of the spawn.
  // A driveway far below that datum can still have a solid floor.
  w.defs.get(w.def.spawn)!.p[1]+=24
  w.advance(90)
  assert.equal(w.actor.riding,driver)
  w.run({type:'move',forward:0,right:0,brake:true})
  w.advance(90)
  const at=w.position(driver)
  t.mock.method(w.physics,'dryEdge',()=> 'edge.water')
  const refused=w.run({type:'recoverRide',id:driver})
  assert(refused.some(e=>e.type==='command.rejected'&&e.data?.reason==='no-parking'))
  assert.equal(w.actor.riding,driver)
  assert(plane(at,w.position(driver))<.001)
  assert(!w.events.since().events.some(e=>['actor.recovered','vehicle.summoned','vehicle.recovered'].includes(e.type)))
  w.run({type:'move',forward:-1,right:0})
  w.advance(60)
  assert(witness(w).speed<0)
})

for(const e of fleet.filter(e=>!e.ride!.cart)){
  test(e.id+' / only explicit recovery moves the active ride and its driver together',t=>{
    const w=driveLane(e,{dir:1,degrees:90,distance:4})
    t.after(()=>w.dispose())
    w.advance(270)
    w.run({type:'move',forward:0,right:0,brake:true})
    w.advance(120)
    const garage=new Garage(w,{} as View)
    garage.open()
    assert.match(garage.html(),/data-action="ride-reset"/)
    for(const cmd of [{type:'recover'},{type:'recoverRide',id:'another'}] as const){
      assert(w.run(cmd).some(e=>e.type==='command.rejected'))
    }
    const before=witness(w),events=w.run({type:'recoverRide',id:driver})
    assert(events.some(e=>e.type==='vehicle.recovered'&&e.subject===driver),JSON.stringify(events))
    assert(!events.some(e=>['vehicle.summoned','actor.recovered','vehicle.dismounted'].includes(e.type)))
    assert.equal(w.actor.riding,driver)
    assert(!w.actor.transition)
    const after=witness(w)
    assert(!after.collision)
    assert(plane(before.p,after.p)>.4)
    assert.equal(before.metres,after.metres)
    assert.deepEqual(replay(w.def,w.recording).snapshot,w.save())
    w.load(w.save())
    assert.equal(w.actor.riding,driver)
    w.run({type:'move',forward:-1,right:0})
    w.advance(35)
    assert(witness(w).speed<0)
  })
}

for(const position of ['sit','ride'] as const)test('cart / keep the seated or pushing operator on reset '+position,t=>{
  const cart=structuredClone(fleet.find(e=>e.ride!.cart)!)
  const s=cart.ride!
  cart.id=driver;cart.yaw=0;delete s.access
  cart.p=vehicleBody([0,.003,0],s,0,0)
  const w=new World(compile([{file:'shop.json',data:{
    schema:1,id:'shop',map:'shop',title:'cart',spawn:'start',
    entities:[{id:'start',p:[0,.012,1],name:'start',anchor:{target:cart.p}},
      {id:'floor',p:[0,-.25,0],name:'floor',body:{mode:'fixed',shape:'box',size:[50,.5,50]}},cart]
  }}],'shop'))
  t.after(()=>w.dispose())
  w.advance(12)
  w.run({type:position,id:driver})
  w.advance(w.actor.transition!.duration+3)
  const before=w.position(driver)
  const events=w.run({type:'recoverRide',id:driver})
  assert(events.some(e=>e.type==='vehicle.recovered'),JSON.stringify(events))
  assert.equal(w.actor.riding,driver)
  assert.equal(!!w.state.vehicles[driver].cartSeat,position==='sit')
  assert(plane(before,w.position(driver))>.4)
  w.load(w.save())
  assert.equal(w.actor.riding,driver)
})
