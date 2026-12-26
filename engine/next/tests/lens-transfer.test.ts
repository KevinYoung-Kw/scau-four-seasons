// SPDX-License-Identifier: MIT
// node --import tsx --test next/tests/lens-transfer.test.ts
import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {PerspectiveCamera,type Vector3} from 'three'
import {canStepOff,doorStation,supports} from '../src/boarding'
import type {Controls} from '../src/controls'
import type {Mount} from '../src/fleet/schema'
import {delta,dist} from '../src/ground'
import {rig} from '../src/hardpoints'
import {createLens,followInput} from '../src/lens'
import {blank,Game} from '../src/sim'
import {attachments} from '../src/fleet/rider'
import {decodeClips,performer} from '../src/performance'
import {testSkin} from './skin'
import {fixture} from './fixture'

const g=await fixture(),dt=1/60
after(()=>g.world.free())
const vehicle=(id:string):Mount|undefined=>id==='so7'?undefined:JSON.parse(readFileSync('local/v15/rebind/fleet/'+id+'.json','utf8'))
const look=(yaw:number)=>({first:false,distance:3.3,yaw,pitch:.315,lastLook:-10,closet:false}) as Controls
const near=(a:number,b:number)=>assert(Math.abs(a-b)<1e-8,[a,b].join(' != '))
function enter(s:Game,i:number){
  const seat=(s.mount??rig).seats[i],side=Math.sign(seat.exit[0])
  s.p.place(s.car.at(seat.exit[0]+side*.46,0,seat.exit[2]-.41))
  s.p.yaw=s.car.yaw;s.preferred=i;s.interact(i!==0)
  assert(s.trip&&s.seatIndex===i,'could not board seat '+i)
}
function finish(s:Game,frame:()=>void=()=>{}){
  for(let n=0;s.trip&&n<500;n++){s.transfer();frame()}
  assert(!s.trip)
}

test('The orbit survives transfers in both directions, cancellation and a parked seat',()=>{
  for(const i of [0,1,3]){
    const s=new Game(g,undefined,vehicle('sedan'),false)
    const yaw=s.car.yaw+(i%2?1:-1)*1.53,input=look(yaw)
    const camera=new PerspectiveCamera(50,16/9),update=createLens(camera,input)
    const frame=()=>{
      s.time+=dt
      followInput(input,s,dt);update(s,dt)
      near(input.yaw,yaw);near(input.pitch,.315)
      near(delta(camera.rotation.y-Math.PI-yaw),0);near(camera.rotation.x,-.315)
    }
    enter(s,i)
    while(s.trip&&s.trip.progress<.81)s.transfer()
    s.interact();finish(s,frame)
    assert(!s.ride)
    enter(s,i);finish(s,frame)
    assert(s.ride)
    for(let n=0;n<120;n++)frame()
    s.interact()
    while(s.trip&&s.trip.progress>.56){s.transfer(true);frame()}
    s.interact();finish(s,frame)
    assert(s.ride)
    s.interact();finish(s,frame)
    assert(!s.ride)
  }
})

test('Only a moving driver recentres, with a bounded arc and immediate free look',()=>{
  for(const hz of [30,60,120])for(const sign of [-1,1]){
    const s=new Game(g,undefined,vehicle('sedan'),false)
    s.ride=true;s.car.yaw=2.86
    const yaw=-1.76,input=look(yaw)
    s.car.speed=.35*sign
    for(let n=0;n<hz;n++)followInput(input,s,1/hz)
    near(input.yaw,yaw);near(input.pitch,.315)
    s.car.speed=sign*6
    for(let n=0;n<3*hz;n++){
      const old=input.yaw
      followInput(input,s,1/hz)
      const sweep=old-input.yaw
      assert(sweep>0&&sweep*hz<=1.721,'sweep '+sweep*hz)
    }
    assert(Math.abs(delta(input.yaw-s.car.yaw))<.004)
    input.lastLook=s.time;input.yaw=yaw;input.pitch=.315
    s.time+=.96
    followInput(input,s,1/hz);near(input.yaw,yaw);near(input.pitch,.315)
    s.time+=2;s.rear=true;s.car.omega=.7
    for(let n=0;n<hz;n++)followInput(input,s,1/hz)
    near(input.yaw,yaw);near(input.pitch,.315)
    input.first=true
    for(let n=0;n<hz;n++)followInput(input,s,1/hz)
    near(input.yaw,yaw+.7);near(input.pitch,.315)
  }
})

test('A walking exit releases on the planted heels, away from the shell, without a final warp',t=>{
  let total=0,peak=0,worst=0
  for(const id of ['so7','sedan','hatch','fastback','cove','wagon','hsparcel42']){
    const m=vehicle(id)
    for(const [i,seat] of (m??rig).seats.entries()){
      if(!m&&i===1)continue // The SO7 front passenger place belongs to the guest.
      const s=new Game(g,undefined,m,false),c=s.car,a=s.p
      enter(s,i);finish(s);s.interact()
      const label=id+' '+i
      assert(s.ride&&s.trip,label)
      const f=s.trip
      let ticks=0
      while(s.trip&&ticks++<300){
        const before=a.point()
        s.transfer(true)
        if(!s.trip)peak=Math.max(peak,dist(before,a))
      }
      worst=Math.max(worst,ticks)
      assert(!s.onBoard&&ticks<165,label+' '+ticks)
      assert(f.progress<=.35&&f.progress>.34,label+' '+f.progress)
      assert.equal(s.doors.angle(i),1,label)
      assert.equal(a.sit,0)
      assert(dist(a,doorStation(c,i))<.003,label)
      assert(canStepOff(g,c,a,f.progress)&&!canStepOff(g,c,a,.36))
      assert(!canStepOff(g,c,a,.15),'cannot hand off midway through a fallback sidestep')
      const floor=a.y
      a.y+=.25
      assert(!canStepOff(g,c,a,f.progress))
      a.y=floor
      const before=a.point(),facing=a.yaw
      const go={...blank(),move:1,yaw:c.yaw+Math.sign(seat.exit[0])*Math.PI/2}
      s.step(go)
      const step=dist(before,a)
      peak=Math.max(peak,step)
      // An outward command begins by pivoting, then pushes off the planted foot.
      assert(step<.015&&Math.sign(seat.exit[0])*delta(a.yaw-facing)>.005,label+' first '+step)
      for(let n=0;n<14;n++)s.step(go)
      assert(dist(before,a)>.055,label+' no departure '+dist(before,a))
      assert.equal(s.doors.angle(i),1)
      total++
    }
  }
  t.diagnostic(JSON.stringify({total,worstTicks:worst,peakMM:+(peak*1000).toFixed(1)}))
  assert.equal(total,26)
  assert(peak<.015)
})

test('The last step releases the shoulders without a one-frame jump in hands or shoes',async t=>{
  const bank=decodeClips(JSON.parse(gunzipSync(readFileSync('next/data/motions.bin')).toString()))
  const modes:[string,number][]=[['so7',0],['so7',3],['sedan',1],['hatch',2],['hsparcel42',2]]
  for(const [id,i] of modes){
    const m=vehicle(id),s=new Game(g,undefined,m,false),a=s.p,c=s.car
    const {anchor,pose,joint}=await testSkin('player',model=>performer(model,bank))
    enter(s,i);finish(s);s.interact()
    const side=s.side,rear=s.rear
    const go={...blank(),move:1,yaw:c.yaw+side*Math.PI/2}
    let last:Vector3[]|undefined,hand=0,release=0,foot=0,planted=0
    let after=0
    for(let k=0;k<240&&after<4;k++){
      s.step(go)
      const f=s.trip,u=f?.progress??0
      if(u>.56)continue
      if(!f)after++
      const leg=f?(m?attachments(a,c,i,u,f.end,true,true):supports(a,c,side,u,f.end,rear,true,true)):{}
      anchor.position.copy(a);anchor.rotation.set(0,a.yaw,0,'YXZ')
      pose({time:s.time,dt,shape:0,grounded:a.grounded,carDoor:!!f,transfer:u,speed:f?0:a.speed,travel:a.travel,
        turn:a.turn,crouch:a.crouch,landing:a.landing,air:a.air,vy:a.vy,vault:a.vault,sit:a.sit,
        driving:!!f,passenger:!!f&&i!==0,rear:!!f&&rear,side:f?side:1,steer:0,kick:0,carry:0,wave:0,look:a.look,
        feet:[0,0],gait:f?undefined:a.stride,sole:f?undefined:(j,x,z)=>a.stride.solve(a,g,j,x,z,1),...leg})
      const next=['leftHand','rightHand','leftFoot','rightFoot'].map(joint)
      if(last&&u<.45){
        const d=next.map((p,j)=>p.distanceTo(last![j])*1000)
        hand=Math.max(hand,d[0],d[1])
        if(after===1){
          release=Math.max(d[0],d[1])
          foot=Math.max(d[2],d[3])
        }
        if(!after&&u<.43)planted=Math.max(planted,d[side>0?3:2])
      }
      last=next
    }
    t.diagnostic(JSON.stringify({id,i,maxHandMM:Math.round(hand),releaseHandMM:Math.round(release),
      releaseFootMM:+foot.toFixed(2),supportMM:+planted.toFixed(2)}))
    assert(hand<55&&release<25,id+' wrist jumped at handoff')
    assert(foot<5&&planted<4,id+' supporting shoe slipped')
    assert.equal(after,4)
  }
})
