// SPDX-License-Identifier: MIT
// From engine/: node --import tsx --test next/tests/saloon.test.ts
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {Group,Vector3} from 'three'
import {skinCases,testSkin} from './skin'
import {Motor} from '../src/drive'
import {Game,Person} from '../src/sim'
import {aperture,boardingStep,smooth} from '../src/boarding'
import {ankleY,seatHipY} from '../src/pose'
import {delta,type P} from '../src/ground'
import {seated} from '../src/fleet/contact'
import {saloon,saloonSupports} from '../src/fleet/saloon'
import type {Mount,Vec} from '../src/fleet/schema'
import {additions} from '../src/court'
import {fixture} from './fixture'

const mounts:Mount[]=['cove','wagon','sedan','hatch','fastback','hsparcel42'].map(id=>
  JSON.parse(readFileSync('local/v15/rebind/fleet/'+id+'.json','utf8')))
const V=(p:P)=>new Vector3(p.x,p.y,p.z)
const distance=(p:P,q:P)=>V(p).distanceTo(V(q))
const matches=(a:P,b:P)=>assert(distance(a,b)<1e-6,JSON.stringify([a,b]))

test('all 23 seats · approach, interruption, open handle, cabin bank, exact seat and exit',()=>{
  let total=0
  for(const m of mounts)for(const [i,seat] of m.seats.entries()){
    total++
    const c=new Motor(47,2,-63,1.29,m)
    c.roll=.067;c.pitch=-.056;c.steer=.23
    const d=m.doors[seat.door!],sign=Math.sign(d.hinge[0])
    const exit=c.at(...seat.exit),start=c.at(seat.exit[0]+sign*.4,0,seat.exit[2]-.39)
    const a=new Person(0,start.x,start.z,-2.81)
    a.place(start)
    const sample=(t:number,reverse=false)=>{
      saloon(c,a,t,i,start,exit,-2.81,reverse)
      return {point:a.point(),yaw:a.yaw,sit:a.sit,f:saloonSupports(a,c,i,t,exit)}
    }
    // The progress clock allocates variable time for approach and turns.
    // Bound yaw velocity on actual fixed 60 Hz ticks, not uniform phase.
    let clock=0,heading=-2.81
    for(let tick=0;clock<1&&tick<600;tick++){
      clock=boardingStep(c,i,clock,start,exit,-2.81,false,true,1/60)
      const yaw=sample(clock).yaw
      assert(Math.abs(delta(yaw-heading))<.15,m.id+' yaw jump')
      heading=yaw
    }
    assert.equal(clock,1)
    const forward=Array.from({length:101},(_,k)=>sample(k/100))
    matches(forward[0].point,start)
    const parked=forward[100],fixed=seated(c,i)
    matches(parked.point,c.at(seat.hip[0],seat.hip[1]-seatHipY,seat.hip[2]))
    assert(Math.abs(delta(parked.yaw-c.yaw))<1e-6)
    assert.equal(parked.sit,1)
    assert.deepEqual(parked.f.mountHands,fixed.mountHands)
    for(let j=0;j<2;j++)matches(new Vector3(...parked.f.mountFeet![j]),new Vector3(...fixed.mountFeet![j]))
    for(let k=100;k>=0;k--){
      const t=k/100,previous=forward[k],current=sample(t)
      matches(current.point,previous.point)
      assert.equal(current.sit,previous.sit)
      assert.equal(current.f.side,sign)
      assert.equal(current.f.passenger,i!==0)
      assert.equal(current.f.rear,m.seats.length===4&&i>=2)
      if(k>0){
        assert(distance(current.point,forward[k-1].point)<.11,m.id+' root jump at '+k)
      }
      if(k>=32&&k<=40){
        const anchor=new Group(),bank=smooth((t-.48)/.33)
        anchor.position.copy(current.point)
        anchor.rotation.set(c.pitch*bank,a.yaw,c.roll*bank,'YXZ')
        const wrist=anchor.localToWorld(new Vector3(...current.f.reach!))
        const h=new Vector3(...d.hinge)
        const p=new Vector3(...d.handle).sub(h).applyAxisAngle(new Vector3(...d.axis),d.angle*aperture(t)).add(h)
        assert(Math.abs(distance(wrist,c.at(p.x,p.y,p.z))-Math.hypot(.044,.06,.062))<1e-6)
      }
      const reverse=sample(t,true)
      if(k>=32)matches(reverse.point,current.point)
      if(!k)matches(reverse.point,exit)
    }
  }
  assert.equal(total,23)
})

for(const file of skinCases('ning'))test(file+' · skinned soles pass over sills, wrists and ankles settle on measured controls',async t=>{
  const {anchor,body,pose,joint:bone,soles}=await testSkin(file)
  const sole=soles(.025).flat()
  assert(sole.length>350)
  const point=new Vector3()
  const error={sill:0,step:0,heel:0,wheel:0,handle:0,brace:0,close:0,ankle:0}
  const target=(p:Vec)=>new Vector3(...p).applyMatrix4(anchor.matrixWorld)
  for(const m of mounts)for(const [i,seat] of m.seats.entries()){
    const c=new Motor(0,0,0,0,m),door=m.doors[seat.door!]
    const side=Math.sign(door.hinge[0]),end=c.at(...seat.exit),high=m.id==='hsparcel42'
    const start={...end,x:end.x+side*.53,z:end.z-.68}
    const a=new Person(0,start.x,start.z,-side)
    for(let k=0;k<=100;k++){
      const u=k/100
      saloon(c,a,u,i,start,end,-side,false)
      const f=saloonSupports(a,c,i,u,end)
      anchor.position.copy(a);anchor.rotation.set(0,a.yaw,0,'YXZ')
      pose({time:k/60,dt:1/60,speed:a.speed,travel:a.travel,turn:0,crouch:0,air:0,vy:0,vault:0,
        sit:a.sit,driving:true,steer:0,kick:0,carry:0,wave:0,look:0,feet:[0,0],...f})
      for(const [j,name] of ['left','right'].entries()){
        const inner=side!==(j?-1:1)
        const foot=bone(name+'Foot'),hand=bone(name+'Hand')
        if(f.mountPlant!>.999)error.ankle=Math.max(error.ankle,foot.distanceTo(target(f.mountFeet![j])))
        if(inner&&f.reachWeight!>.995){
          const kind=u<.52?'handle':'brace'
          error[kind]=Math.max(error[kind],hand.distanceTo(target(f.reach!)))
        }
        if(!inner&&f.closeWeight!>.995)error.close=Math.max(error.close,hand.distanceTo(target(f.close!)))
        if(k===100){
          const [x,y,z]=seat.feet[j]
          error.heel=Math.max(error.heel,foot.distanceTo(new Vector3(x,y+ankleY,z)))
          if(!i)error.wheel=Math.max(error.wheel,hand.distanceTo(target(f.mountHands![j])))
        }
      }
      if(u<.4||u>.89)continue
      for(const j of sole){
        body.getVertexPosition(j,point).applyMatrix4(body.matrixWorld)
        const x=side*point.x
        if(high){
          // The truck has a wheel housing and two distinct entry levels.
          if(x<1.031&&x>=.897&&point.z>2.39&&point.z<2.52)error.step=Math.max(error.step,.638-point.y)
          if(x<.891&&x>.72&&point.z>1.46)error.sill=Math.max(error.sill,.85-point.y)
        }else if(x>.725&&x<.933)error.sill=Math.max(error.sill,door.sill![1]-point.y)
      }
    }
  }
  t.diagnostic('Peak target or obstacle error (mm) '+JSON.stringify(Object.fromEntries(Object.entries(error).map(([k,v])=>[k,+(1000*v).toFixed(2)]))))
  assert(error.sill<.003&&error.step<.003)
  assert(error.heel<.002&&error.wheel<.002)
  assert(error.handle<.01&&error.ankle<.012)
  assert(error.brace<.055&&error.close<.055)
})

test('campus simulation · interrupt the transfer, resume and leave by the requested door',async()=>{
  const g=await fixture(additions)
  try{
    for(const m of mounts)for(const [i,seat] of m.seats.entries()){
      const s=new Game(g,undefined,m),p=s.p
      p.place(s.car.at(...seat.exit))
      s.preferred=i
      s.interact(i!==0)
      assert(s.trip,m.id+' '+i+' cannot enter')
      assert.equal(s.seatIndex,i)
      for(let k=0;k<480&&s.trip.progress<.604;k++)s.transfer()
      assert(s.car.door>.94)
      s.interact()
      for(let k=0;k<7;k++)s.transfer()
      assert(!s.trip.enter)
      s.interact()
      for(let k=0;s.trip&&k<480;k++)s.transfer()
      assert(s.ride&&!s.trip)
      matches(p,s.seatPoint)
      s.interact()
      for(let k=0;s.trip&&k<480;k++)s.transfer()
      assert(!s.ride&&!s.trip)
      assert.equal(s.car.door,0)
      assert(distance(p,s.car.at(...seat.exit))<.015)
    }
  }finally{g.world.free()}
})
