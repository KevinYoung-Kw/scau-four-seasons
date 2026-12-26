// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import type {Entity,Vec} from '../src/content/schema'
import {WaterField} from '../src/content/water'
import {forward,right,vadd} from '../src/kernel/math'
import {ready,type Physics} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {basketLoad,basketPoint} from '../src/systems/basket'
import {displacement} from '../src/systems/fluid'
import {toVehicle} from '../src/systems/riding'

test('displacement / dry columns skip rotation, stacked layers still resolve at the rotated base',()=>{
  const water=new WaterField([
    {id:'lower',name:'lower',p:[0,0,0],water:{size:[6,6],depth:2}},
    {id:'upper',name:'upper',p:[0,4,0],water:{size:[6,6],depth:1}}
  ])
  const box:Entity={id:'box',name:'box',p:[5,0,0],body:{shape:'box',mode:'dynamic',size:[2,.5,.25]}}
  let reads=0
  // Cyclic axis permutation puts the long side on the vertical axis.
  const p={water,p:()=>box.p,object:()=>({rotation(){reads++;return {x:.5,y:.5,z:.5,w:.5}}})} as unknown as Physics
  assert.equal(displacement(p,box),undefined)
  assert.equal(reads,0)
  for(const y of [5,4,3.5,3,2.986,2.984,0,-.25,-2.014,-2.016]){
    box.p=[0,y+1,0]
    const bottom=box.p[1]-1,wet=displacement(p,box)
    assert.deepEqual(wet?.sample,water.at(0,0,bottom))
    if(wet){
      assert.deepEqual(wet.base,[0,bottom,0])
      assert.equal(wet.volume,.25)
      assert.equal(wet.displaced,.25*Math.min(2,wet.sample.level-bottom)/2)
    }
  }
  assert.equal(reads,10)
})

test('vehicle / wheel and cargo offsets preserve each component including signed zero',()=>{
  const points:Vec[]=[[0,0,0],[0,-0,0],[-0,0,-0],[0,.19,-1.34],[-.81,.004,2.18],[1,-1,1]]
  const angles=[0,-0,.181,-.593,Math.PI/2,Math.PI]
  for(const local of points)for(const yaw of angles)for(const pitch of angles)for(const roll of angles){
    const [u,v,z]=local,c=Math.cos(pitch),s=Math.sin(pitch)
    const x=u*Math.cos(roll)-v*Math.sin(roll),y=u*Math.sin(roll)+v*Math.cos(roll)
    const target=vadd(vadd([0,y*c-z*s,0],right(yaw),x),forward(yaw),-y*s-z*c)
    assert.deepEqual(toVehicle(local,yaw,pitch,roll),target)
    assert.equal(toVehicle(local,0,pitch,roll)[1],target[1])
  }
})

test('basket / a tilted campus cargo bed observes every loose item in world order on each read',async()=>{
  await ready()
  const w=new World(compile(loadSources('campus'),'campus'))
  try{
    const p=w.physics,car=w.defs.get('fleet.orchard')!,spec=car.ride!
    const v={yaw:.75,pitch:.17,roll:-.12,steer:.35}
    const floor=basketPoint(spec,v,p.p(car.id))
    const ids=p.dynamic.filter(id=>id==='sport.ball'||id==='sport.second')
    assert.equal(ids.length,2)
    for(const [i,id] of ids.entries()){
      const offset:Vec=[i?.2:-.2,p.looseBounds(id).half,0]
      p.warp(id,vadd(floor,toVehicle(offset,v.yaw,v.pitch,v.roll)))
    }
    assert.deepEqual(basketLoad(p,car,v),ids)
    p.hold(ids[0],true)
    assert.deepEqual(basketLoad(p,car,v),[ids[1]])
    p.warp(ids[1],vadd(floor,[50,0,0]))
    assert.deepEqual(basketLoad(p,car,v),[])
    p.hold(ids[0],false)
    assert.deepEqual(basketLoad(p,car,v),[ids[0]])
  }finally{w.dispose()}
})
