// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {Entity} from '../src/content/schema'
import type {SpeedHump} from '../src/content/speedHumps'
import {DT,G,type Corners} from '../src/kernel/protocol'
import {humpContact,humpRebound,humpSpeed,roadPitch} from '../src/systems/humpWork'

const bike:NonNullable<Entity['ride']>={
  seat:[0,1,0],grip:[0,1,-.55],foot:[0,.2,0],steeringAxis:[0,1,0],summon:false,
  wheelbase:1.5,wheelRadius:.24,offset:[0,.55,0],maxSpeed:9,parking:[],
  steeringPivot:[0,.24,-.58],frontHub:[0,.24,-.75],rearHub:[0,.24,.75]
}
const strip:SpeedHump={id:'front',kind:'small',center:[0,0,-.75],along:[0,1],halfLength:.16,
  height:.039,halfWidth:1,taper:.2}
const pose={yaw:0,steer:0,roll:0,pitch:0}
const both=(a=0,b=0)=>({heights:[a,a,b,b] as Corners,loose:0})
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`)

test('hump / gravity and damping use the accepted wheel rise and physical substep duration',()=>{
  const start=both(),climb=both(.006),half=both(.003),u=4
  const up=humpSpeed(bike,start,climb,u,DT)
  const back=humpSpeed(bike,climb,start,up,DT)
  // Symmetric support gives the front axle half the load. Climbing
  // stores m g dh, descending can only return what was stored.
  const damper=2*.45*2*Math.PI*3
  close((u*u-up*up)/2,.5*(G*.006+damper*.006**2/DT))
  close((u*u-back*back)/2,damper*.006**2/DT)
  const mid=humpSpeed(bike,start,half,u,DT/2)
  close(humpSpeed(bike,half,climb,mid,DT/2),up)
  close(humpSpeed(bike,start,climb,-u,DT),-up)
  assert.ok(humpSpeed(bike,start,climb,u,DT/2)<up)
  assert.equal(humpSpeed(bike,climb,start,0,DT),0)
  assert.equal(humpSpeed(bike,start,climb,.01,DT),0)
  assert.equal(humpSpeed(bike,climb,start,bike.maxSpeed,DT),bike.maxSpeed)
  close(roadPitch(bike,Math.asin(.006/bike.wheelbase),climb),0)
})

test('hump / actual treads pick separate strips, corner trail, taper and deck',()=>{
  const rear:SpeedHump={...strip,id:'rear',center:[0,0,.75],height:.042}
  const sample=humpContact([strip,rear],bike,[0,.003,0],pose)
  assert.deepEqual(sample.heights,[.039,.039,.042,.042])
  const edge=humpContact([strip],bike,[.9,.003,0],pose)
  close(edge.heights[0],.039/2)
  // The fork steers the front tread back onto the strip.
  const off=humpContact([strip],bike,[1.03,.003,0],pose)
  const turned=humpContact([strip],bike,[1.03,.003,0],{...pose,steer:.5})
  assert.equal(off.heights[0],0)
  assert.ok(turned.heights[0]>0)
  const cart={...bike,cart:{track:.46,rearTrack:.5,trail:.018}}
  const pair=humpContact([strip,rear],cart,[.96,.003,0],pose)
  assert.deepEqual(pair.heights,[.039,0,.042,0])
  assert.deepEqual(humpContact([strip,rear],bike,[0,4,0],pose).heights,[0,0,0,0])
})

test('hump / launch pays for vertical velocity once, flight and touchdown add no energy',()=>{
  const before={...both(.02),axles:{air:0,front:1.2,rear:0}}
  const after=humpContact([strip],bike,[0,.02,0],{...pose,axles:{air:1,front:1.1,rear:0}})
  const departure=humpSpeed(bike,before,after,4,DT)
  close(4**2-departure**2,.5*1.2**2)
  const release=humpRebound(before,after)!
  assert.ok(release.front>0&&release.front<1.1)
  assert.equal(humpRebound(after,{...after,axles:release}),release)
  assert.equal(humpSpeed(bike,after,after,departure,DT),departure)
  assert.equal(humpSpeed(bike,after,both(),departure,DT),departure)
  const air=humpContact([strip],bike,[0,.003,0],{...pose,axles:{air:3,front:-.3,rear:-.3}})
  assert.equal(air.loose,15)
  assert.equal(humpSpeed(bike,air,both(.02,.02),4,DT),4)
})
