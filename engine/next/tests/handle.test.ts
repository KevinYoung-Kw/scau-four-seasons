// SPDX-License-Identifier: MIT
// From engine/: node --import tsx --test next/tests/handle.test.ts
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import test from 'node:test'
import {Vector3} from 'three'
import {fixture} from './fixture'
import {testSkin} from './skin'
import {Game,blank} from '../src/sim'
import {additions} from '../src/court'
import {dist} from '../src/ground'
import {rig} from '../src/hardpoints'
import {decodeClips,performer} from '../src/performance'
import type {Mount} from '../src/fleet/schema'

const bank=decodeClips(JSON.parse(gunzipSync(readFileSync('next/data/motions.bin')).toString()))
const request=(s:Game)=>s.step({...blank(),actions:['close']})

test('Leave the door open, walk around the edge and make actual palm contact before pushing',async t=>{
 const g=await fixture(additions)
 let total=0,worst=0,wristError=0,longest=0,step=0
 try{
  for(const id of ['so7','wagon','sedan','hatch','fastback','cove','hsparcel42']){
   const m:Mount|undefined=id==='so7'?undefined:JSON.parse(readFileSync('local/v15/rebind/fleet/'+id+'.json','utf8'))
   for(const [i,seat] of (m??rig).seats.entries()){
    const s=new Game(g,undefined,m),a=s.p,c=s.car
    const side=Math.sign(seat.exit[0])
    if(!m&&i===1){
      // So7 reserves this seat for a guest. Anyone can close its door.
      a.place(c.at(seat.exit[0],0,seat.exit[2]));s.doors.set(i,1)
    }else{
      a.place(c.at(seat.exit[0]+side*.46,0,seat.exit[2]-.41))
      a.yaw=c.yaw;s.preferred=i;s.interact(i!==0)
      assert(s.trip&&s.seatIndex===i)
      for(let k=0;s.trip&&k<420;k++)s.transfer()
      assert(s.ride&&!s.trip)
      s.interact()
      for(let k=0;s.trip&&k<420;k++)s.transfer(true)
      assert(!s.ride&&!s.trip&&s.events.some(e=>e.name==='door.leftOpen'))
    }
    assert.equal(s.doors.angle(i),1)
    assert(s.nearDoor!==undefined)
    const {anchor,body,pose,joint,hands}=await testSkin('player',model=>performer(model,bank))
    const vertices=hands(),v=new Vector3(),label=id+' seat '+i
    let frames=0,contact=0,pressing=0
    request(s)
    while(s.shutting&&frames++<300){
      const f=s.shutting.pose(),angle=s.doors.angle(i)
      anchor.position.copy(a);anchor.rotation.set(0,a.yaw,0,'YXZ')
      pose({time:s.time,dt:1/60,shape:0,grounded:true,speed:a.speed,travel:a.travel,
        turn:a.turn,crouch:a.crouch,landing:0,air:0,vy:0,vault:0,sit:0,driving:false,
        steer:0,kick:0,carry:0,wave:0,look:a.look,feet:[0,0],gait:a.stride,
        sole:(j,x,z)=>a.stride.solve(a,g,j,x,z,1),...f})
      if(f.reachWeight!>.985){
        const j=f.side===1?1:0
        const wrist=joint(j?'rightHand':'leftHand')
        const goal=new Vector3(...f.reach!).applyMatrix4(anchor.matrixWorld)
        wristError=Math.max(wristError,wrist.distanceTo(goal))
        const pull=s.doors.panel(i)!.pull
        let gap=Infinity
        for(const k of vertices[j]){
          body.getVertexPosition(k,v).applyMatrix4(body.matrixWorld)
          gap=Math.min(gap,v.distanceTo(pull))
        }
        worst=Math.max(worst,gap)
        contact++
        if(angle<.999)pressing++
        assert(gap<.018,label+' palm gap '+Math.round(gap*1000)+' mm')
      }
      const before=a.point()
      s.step(blank())
      step=Math.max(step,dist(a,before))
      const next=s.doors.angle(i)
      if(next<angle){
        assert(contact>0,label+' moved without touching')
        assert(s.doors.clear(i,angle,next,g,[a]),label+' closed through the walker')
      }
    }
    assert(frames<300&&pressing>=2&&contact>=5,label)
    assert.equal(s.doors.angle(i),0,label)
    assert(s.events.some(e=>e.name==='door.close'))
    longest=Math.max(longest,frames)
    total++
   }
  }
  assert.equal(total,27)
  t.diagnostic(JSON.stringify({total,longest,stepMM:Math.round(step*1000),handMM:Math.round(worst*1000),wristMM:Math.round(wristError*1000)}))
  assert(wristError<.013&&step<.05)
 }finally{g.world.free()}
})

test('Moving away releases the panel, leaving its angle intact for the next attempt',async()=>{
 const g=await fixture(additions)
 try{
   const s=new Game(g),seat=rig.seats[0]
   s.p.place(s.car.at(...seat.exit))
   s.doors.set(0,1)
   request(s)
   for(let n=0;n<240&&s.shutting&&s.doors.angle(0)>.94;n++)s.step(blank())
   const open=s.doors.angle(0)
   assert(open>.72&&open<.94)
   s.step({...blank(),move:1,yaw:s.car.yaw})
   for(let k=0;k<14&&s.shutting;k++)s.step(blank())
   assert(!s.shutting&&s.events.some(e=>e.name==='door.release'))
   assert.equal(s.doors.angle(0),open)
   request(s)
   for(let n=0;n<300&&s.shutting;n++)s.step(blank())
   assert.equal(s.doors.angle(0),0)
 }finally{g.world.free()}
})
