// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {RoomGame} from '../src/online/room'
import {venues} from '../src/online/venues'
import {RATE,type RoomFrame} from '../src/online/types'
import {footballArc,roomDelayMs,RoomTimeline} from '../src/online/timeline'
import {expandDelta} from '../src/online/stream'
import {validFrame} from '../src/online/link'
import {paceStream,RoomStream} from '../scripts/rooms/stream'
import {charge,Traffic} from '../scripts/rooms/traffic'

const seats=4,rooms=2,seconds=90,kbps=384
function pitch(){
  const game=new RoomGame()
  const ids=Array.from({length:seats},(_,i)=>'p'+i)
  for(const id of ids){
    game.add(id)
    game.input(id,{op:'pose',mode:'foot',p:venues.football.point,speed:0,yaw:0})
  }
  game.input(ids[0],{op:'ask',sport:'football',format:'versus'})
  for(const id of ids.slice(1))game.input(id,{op:'accept'})
  for(const id of ids)game.input(id,{op:'ready'})
  assert.equal(game.frame().game?.players.length,seats)
  return game
}

test('room / sparse coordinates never enter the shared ball or player history',()=>{
  const frame=pitch().frame()
  assert.ok(validFrame(frame))
  for(const key of ['ball','velocity','target']){
    assert.equal(validFrame({...frame,game:{...frame.game,[key]:Array(3)}}),false)
  }
  const broken=structuredClone(frame)
  Reflect.deleteProperty(broken.actors[0].p,1)
  assert.equal(validFrame(broken),false)
})

type Packet={tick:number;at:number;live:boolean;bytes:number}
const quantile=(values:number[],q:number)=>values.sort((a,b)=>a-b)[Math.floor(values.length*q)]
// Replay the same send schedule at display rate. Observe the shared time
// coordinate rather than penalizing a real stop at a whistle or a tackle.
function playback(packets:Packet[],rough:boolean){
  const noise=[2,9,-8,13,rough?80:33,-5,9,-5,-8,13,-2,-2,7,13,25,11,2,17,-11,20,-8,2,13,-9,-8,
    11,-5,8,-2,2,8,rough?65:35,15,7,0,1,-6,-5]
  const timeline=new RoomTimeline(),history:Packet[]=[]
  const hz=120
  let i=0,delivered=0,last=0,stopped=0,samples=0,lag=0
  for(let j=0;j<hz*seconds;j++){
    const now=j*1000/hz,t=now-roomDelayMs
    while(i<packets.length){
      const packet=packets[i]
      // Ordered WebSocket: a late packet can bunch following deliveries.
      const arrival=Math.max(delivered,packet.at+45+noise[i%noise.length])
      if(arrival>now)break
      delivered=arrival
      history.push({...packet,at:timeline.push(packet.tick,arrival)})
      i++
    }
    if(!history.length)continue
    while(history.length>2&&history[1].at<=t)history.shift()
    const [a,b=a]=history
    const frac=Math.max(0,Math.min(1,(t-a.at)/Math.max(1,b.at-a.at)))
    const tick=a.tick+(b.tick-a.tick)*frac
    assert.ok(tick>=last&&tick<=b.tick,'shared clock never reverses or extrapolates')
    if(j>2*hz&&a.live&&b.live){
      if((tick-last)*hz/RATE<.1)stopped++
      lag+=now-45-tick*1000/RATE
      samples++
    }
    last=tick
  }
  assert.ok(samples>seconds*hz*.8)
  return {stalled:stopped/samples,lag:lag/samples}
}

// The two rooms have identical fan-out and inputs. Charge both copies per
// tick to the same bucket, including the 48 bytes per listener. No timers,
// public server, browser, rendering assumptions or prerecorded game states.
function channel(legacy=false,rough=false){
  const budget=new Traffic({kbps},0),clock:{nextSend:number;pace?:number}={nextSend:0}
  const stream=new RoomStream(),packets:Packet[]=[]
  let received:RoomFrame|undefined,total=0
  function send(frame:RoomFrame){
    const tick=frame.tick,now=Math.ceil(tick*1000/RATE/8)*8
    // Simulate skipped publishes under backpressure, never drop an
    // already committed delta on an ordered connection.
    if(now<clock.nextSend||rough&&(tick%51===0||tick%87===0))return
    const update=stream.prepare(frame)
    if(!update)return
    const ordinary=update.court??update.delta
    const wire=(legacy?ordinary:update.packed)??JSON.stringify({type:'frame',frame})
    const cost=seats*charge(wire)
    if(!budget.take(cost*rooms,now))return
    const raw=JSON.parse(wire)
    const next=raw.type==='frame'?raw.frame:expandDelta(received,raw)
    assert.ok(validFrame(next))
    if(!legacy&&ordinary){
      // Covers full-precision starts, kick/goal metadata, bounced balls,
      // outstanding baselines and thousands of successive relative steps.
      assert.deepEqual(next,expandDelta(received,JSON.parse(ordinary)))
    }
    received=next
    update.commit()
    const interval=budget.interval(cost,rooms)
    if(legacy){
      clock.pace=((clock.pace??Math.min(interval,100))*7+interval)/8
      clock.nextSend=now+clock.pace
    }else paceStream(clock,now,interval)
    packets.push({at:now,tick,live:next.game?.phase==='live',bytes:Buffer.byteLength(wire)})
    total+=cost*rooms
  }
  function report(){
    const gaps=packets.slice(1).map((p,i)=>(p.tick-packets[i].tick)*1000/RATE)
    return {hz:packets.length/seconds,kbps:total*8/seconds/1000,median:quantile(packets.map(p=>p.bytes),.5),
      p95:quantile(gaps,.95),...playback(packets,rough)}
  }
  return {send,report}
}

test('room / ten footballers, two busy rooms, bounded traffic and skipped or bunched updates',()=>{
  const game=pitch(),old=channel(true),fast=channel(),weak=channel(false,true)
  for(let step=0;step<seconds*RATE;step++){
    if(step%6===0){
      const {actors,game:g}=game.frame()
      for(const a of actors){
        if(a.bot)continue
        const own=g!.owner===a.id,dx=g!.ball[0]-a.p[0],dz=g!.ball[2]-a.p[2],d=Math.max(.01,Math.hypot(dx,dz))
        const key=own?step%120?undefined:step%360?'power':'primary':d<2?'power':undefined
        game.input(a.id,{op:'play',fast:true,x:own?.37*Math.sin(step*.02):dx/d,z:own?a.team?1:-1:dz/d,key,power:.65})
      }
    }
    game.step()
    if(step%3===2){
      const frame=game.frame()
      old.send(frame);fast.send(frame);weak.send(frame)
    }
  }
  const legacy=old.report(),current=fast.report(),rough=weak.report()
  const reason=JSON.stringify({legacy,current,rough})
  if(process.env.ROOM_TRACE)console.log(reason)
  assert.ok(game.frame().game!.hits>20)
  assert.ok(current.kbps<kbps&&rough.kbps<kbps,reason)
  assert.ok(current.median<legacy.median*.5&&current.hz>=17&&current.hz>legacy.hz*2,reason)
  assert.ok(current.p95<=100&&current.stalled<.005&&current.lag<125,reason)
  assert.ok(rough.hz>=15&&rough.stalled<.02&&rough.lag<160,reason)
})

test('room / loft interpolation follows confirmed gravity, never adds lift to bounces or stops',()=>{
  const game=pitch()
  game.input('p0',{op:'play',x:1,z:0,fast:false,key:'short'})
  const sample=()=>{
    const {tick,game:g}=game.frame()
    return {t:tick*1000/RATE,p:g!.ball,v:g!.velocity}
  }
  const a=sample()
  for(let i=0;i<6;i++)game.step()
  const mid=sample()
  for(let i=0;i<6;i++)game.step()
  const b=sample()
  const line=(a.p[1]+b.p[1])*.5
  assert.ok(mid.p[1]-line>.04)
  assert.ok(Math.abs(line+footballArc(a,b,.5)-mid.p[1])<1e-8)
  for(const f of [0,1])assert.equal(footballArc(a,b,f),0)
  assert.equal(footballArc(b,{...a,t:b.t+150},.5),0)
  assert.equal(footballArc(a,{...b,p:a.p},.5),0)
  assert.equal(footballArc(a,{...b,t:600},.5),0)
})
