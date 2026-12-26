// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PeerMotion} from '../src/online/peers'
import {RoomTimeline,roomDelayMs} from '../src/online/timeline'
import {RATE,type RoomActor} from '../src/online/types'

const walker=(x:number):RoomActor=>({id:'walk',name:'周',mode:'foot',speed:4,yaw:0,p:[x,0,0]})
// 4 m/s for 20 seconds. Packet *arrival* is deliberately uneven, but the
// simulation advances in regular steps and never teleports.
function walk(stride:number,noise:number[],present:number,correct:boolean){
  const clock=new RoomTimeline(),track=new PeerMotion()
  // Arrival-only reference. Keep it independent of both the room clock and
  // the per-walker filter so changes to one cannot move the baseline.
  const raw:{x:number;at:number}[]=[]
  let i=0,prev=0,latest=0,count=0,stopped=0,error=0,lag=0
  for(let frame=0;frame<20*present;frame++){
    const now=frame*1000/present
    while(true){
      const tick=i*stride,t=tick*1000/RATE,arrival=t+42+noise[i%noise.length]
      if(arrival>now)break
      latest=t*.004
      if(correct)track.push(walker(latest),clock.push(tick,arrival))
      else raw.push({x:latest,at:arrival})
      i++
    }
    if(!i)continue
    const t=now-roomDelayMs
    while(raw.length>2&&raw[1].at<=t)raw.shift()
    const [l,r=l]=raw
    const x=correct?track.sample(now).p[0]:l.x+(r.x-l.x)*Math.min(1,Math.max(0,(t-l.at)/Math.max(1,r.at-l.at)))
    assert.ok(x<=latest+1e-8&&x>=prev-1e-8,'never predict, overshoot or walk backwards')
    if(frame>2*present){
      const speed=(x-prev)*present
      if(speed<.4)stopped++
      error+=(speed-4)**2
      lag+=now-42-x/.004
      count++
    }
    prev=x
  }
  return {rms:Math.sqrt(error/count),stopped,lag:lag/count}
}

test('room / steady LAN keeps the short presentation offset',()=>{
  for(const hz of [30,60,120]){
    const w=walk(3,[0],hz,true)
    assert.ok(w.rms<1e-8)
    assert.ok(Math.abs(w.lag-roomDelayMs)<1e-6)
  }
})
test('room / delayed and bunched deliveries preserve stride at 10 and 20 updates per second',()=>{
  for(const step of [3,6])for(const hz of [30,60,120]){
    const noise=[0,17,-11,20,-8,2,13,-9,-8,11,-5]
    const raw=walk(step,noise,hz,false),clocked=walk(step,noise,hz,true)
    const reason=JSON.stringify({step,hz,raw,clocked})
    if(process.env.ROOM_TRACE)console.log(reason)
    assert.ok(clocked.rms<.25*raw.rms,reason)
    assert.ok(clocked.lag<=151,reason)
    assert.equal(clocked.stopped,0,reason)
  }
})
test('room / duplicate ticks, idle heartbeats, reconnect and tab resume are not motion samples',()=>{
  const clock=new RoomTimeline()
  assert.equal(clock.push(0,450),450)
  assert.equal(clock.push(0,464),450)
  assert.equal(clock.push(24,850),850)
  assert.equal(clock.push(27,900),900)
  assert.equal(clock.push(3000,53000),53000)
  assert.equal(clock.push(0,53100),53100)
  assert.equal(clock.push(3,53150),53150)
  // Same arrival, two different snapshots. The samples remain ordered.
  assert.ok(clock.push(6,53150)>53150)
})

test('room / asynchronous walkers stay smooth when other people publish between their poses',()=>{
  for(const mode of ['foot','ride','swim'] as const)for(const hz of [30,60,120])for(const cadence of [4,5,6]){
    const track=new PeerMotion(),room=new RoomTimeline()
    let prior=0,next=0,latest=0,maxLag=0,missed=0,frames=0,error=0
    // 60 Hz host, one sender every 4–6 ticks. Other people cause a
    // broadcast every three ticks. Quantise positions as the wire does.
    for(let i=0;i<8*hz;i++){
      const now=i*1000/hz
      while(next*1000/RATE<=now){
        const sample=Math.floor(next/cadence)*cadence
        latest=Math.round(sample*4000/RATE)*.001
        track.push({...walker(latest),mode},room.push(next,next*1000/RATE))
        next+=3
      }
      const x=track.sample(now).p[0]
      assert.ok(x>=prior-1e-7&&x<=latest+1e-7)
      if(i>2*hz){
        const speed=(x-prior)*hz
        if(speed<.4)missed++
        maxLag=Math.max(maxLag,now-x/.004)
        frames++;error+=(speed-4)**2
      }
      prior=x
    }
    const rms=Math.sqrt(error/frames)
    if(process.env.ROOM_TRACE&&mode==='foot')console.log({hz,cadence,missed,rms,maxLag})
    assert.equal(missed,0)
    assert.ok(rms<.20&&maxLag<=158,JSON.stringify({mode,hz,cadence,missed,rms,maxLag}))
  }
})

test('room / stale motion does not swallow a stop, live rename, parcel, action or instant trip',()=>{
  const track=new PeerMotion()
  track.push(walker(0),0)
  track.push({...walker(0),name:'朋友'},50)
  assert.equal(track.actor.name,'朋友')
  track.push(walker(.4),100)
  track.push({...walker(.4),speed:0},150)
  track.push({...walker(.4),speed:0,parcel:'hold',action:'wave',actionId:3},175)
  assert.equal(track.actor.parcel,'hold')
  assert.equal(track.sample(265).action,'wave')
  assert.equal(track.sample(400).p[0],.4)
  assert.equal(Math.hypot(...track.sample(450).velocity),0)
  track.push({...walker(300),mode:'football'},460)
  assert.equal(track.sample(462).p[0],300)
  assert.equal(track.sample(462).action,undefined)
})
