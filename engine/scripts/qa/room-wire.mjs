// SPDX-License-Identifier: MIT
// Run from engine/ with node --import tsx scripts/qa/room-wire.mjs.
// Real, local-only CampusLink sockets. Output aggregate numbers only.
import assert from 'node:assert/strict'
import {setTimeout as pause} from 'node:timers/promises'
import {WebSocket} from 'ws'
import {startServer} from '../rooms/server.ts'
import {charge} from '../rooms/traffic.ts'
import {CampusLink} from '../../src/online/link.ts'
import {venues} from '../../src/online/venues.ts'

const limits={kbps:384,maxRooms:2,seatsPerRoom:4,compactOnly:true}
const vehicleIds=['fleet.blue','fleet.yellow','fleet.cycle','fleet.ruby']
const seconds=Number(process.env.QA_SECONDS??10)
assert.ok(Number.isInteger(seconds)&&seconds>=5&&seconds<=90)
const round=n=>Math.round(n*100)/100
const foot=p=>({op:'pose',mode:'foot',speed:0,yaw:0,p})

async function until(predicate){
  const until=performance.now()+6000
  while(!predicate()){
    assert.ok(performance.now()<until,'Timed out waiting for the local room')
    await pause(10)
  }
}
function chase(peer,step){
  const {game,actors}=peer.frame,a=actors.find(p=>p.id===peer.link.id)
  const dx=game.ball[0]-a.p[0],dz=game.ball[2]-a.p[2],d=Math.max(.01,Math.hypot(dx,dz))
  const own=game.owner===a.id,key=own?(step%18?undefined:'primary'):(d<1.9?'power':undefined)
  assert.ok(peer.link.send({op:'play',fast:true,x:own?.32*Math.sin(step*.12):dx/d,z:own?(a.team?1:-1):dz/d,key}))
}
function drive(peer,i,t){
  const u=t*.34+i,v=6.12+.1*Math.cos(t)
  const vehicle={id:vehicleIds[i],p:[110.2+i*2+18*Math.cos(u),.34*Math.sin(u),458.45+18*Math.sin(u)],
    yaw:2*Math.sin(t*.24+i),pitch:.03*Math.cos(u),roll:.14*Math.sin(t*.8+i),speed:v,
    steer:.12*Math.sin(t*.94),travel:t*6.12,...(i===2?{crank:Math.atan2(Math.sin(t*4),Math.cos(t*4))}:{})}
  assert.ok(peer.link.send({op:'pose',mode:'ride',p:vehicle.p,yaw:vehicle.yaw,speed:v,vehicle,
    look:'school',hair:'day',attire:'canvas',dye:'sky',height:173}))
}
async function measure(mode){
  const service=await startServer({port:0,...limits})
  const url='ws://127.0.0.1:'+service.port+'/room'
  const all=[],groups=[],gaps=[]
  let recording=false,up=0,inputs=0,down=0,full=0,packed=0
  globalThis.WebSocket=class Wire extends WebSocket{
    constructor(...args){
      super(...args)
      this.addEventListener('message',({data})=>{
        if(!recording)return
        down+=charge(data)
        const msg=JSON.parse(data)
        if(msg[0]==='m')packed++
        else if(msg.type==='frame')full++
      })
    }
    send(data){
      if(recording){up+=Buffer.byteLength(data);inputs++}
      super.send(data)
    }
  }
  async function enter(invite){
    const link=new CampusLink('test.room.wire')
    const peer={link,samples:new Map()}
    all.push(peer)
    link.onFrame=frame=>{
      peer.frame=frame
      if(!recording)return
      const now=performance.now()
      if(peer.last!==undefined)gaps.push(now-peer.last)
      peer.last=now
      // Compare all authoritative fields on every common tick, including
      // time, ownership, actions, ball flight, body transforms and seats.
      peer.samples.set(frame.tick,JSON.stringify([frame.game,frame.actors,frame.vehicles,frame.events]))
    }
    link.connect(url,invite)
    await until(()=>link.sharedVehicles)
    assert.ok(link.send(foot(venues.football.point)))
    return peer
  }
  try{
    for(let i=0;i<limits.maxRooms;i++){
      const host=await enter(),group=[host]
      groups.push(group)
      while(group.length<limits.seatsPerRoom)group.push(await enter(host.link.invite))
      await until(()=>group.every(p=>p.frame?.actors.length===group.length))
      if(mode!=='driving'){
        assert.ok(host.link.send({op:'ask',sport:'football',format:mode==='mixed'?'practice':'versus'}))
        await until(()=>group.every(p=>p.frame.offer))
        if(mode==='football'){
          for(const p of group.slice(1))assert.ok(p.link.send({op:'accept'}))
          await until(()=>group.every(p=>p.frame.offer?.extra.length===2))
          for(const p of group.slice(1))assert.ok(p.link.send({op:'ready'}))
        }
        assert.ok(host.link.send({op:'ready'}))
        await until(()=>group.every(p=>p.frame.game?.sport==='football'))
      }
    }
    const interval=mode==='football'?100:80
    function update(step){
      for(const group of groups){
        if(mode==='football')group.forEach(p=>chase(p,step))
        else if(mode==='driving')group.forEach((p,i)=>drive(p,i,step*interval/1000))
        else{
          chase(group[0],step)
          drive(group[1],0,step*interval/1000)
          drive(group[2],1,step*interval/1000)
        }
      }
    }
    update(0)
    if(mode==='mixed'){
      await until(()=>all.every(p=>p.frame.vehicles?.length===2))
      for(const [,driver,,passenger] of groups){
        const v=driver.frame.vehicles.find(c=>c.id===vehicleIds[0])
        assert.ok(passenger.link.send(foot(v.p)))
        assert.ok(passenger.link.send({op:'board',id:v.id,driver:driver.link.id}))
      }
      await until(()=>groups.every(g=>g.every(p=>p.frame.vehicles.some(v=>v.passengers.includes(g[3].link.id)))))
    }
    // Keep startup keyframes out of the steady-state measurement.
    for(let k=1;k<=30;k++){update(k);await pause(interval)}
    const start=performance.now()
    recording=true
    for(let step=1;step<=seconds*1000/interval;step++){
      update(step+30)
      await pause(Math.max(1,start+step*interval-performance.now()))
    }
    recording=false
    const elapsed=performance.now()-start
    const commonTicks=groups.map(group=>{
      let same=0
      for(const [tick,state] of group[0].samples){
        if(!group.every(p=>p.samples.has(tick)))continue
        for(const p of group)assert.ok(p.samples.get(tick)===state,'room state diverged at tick '+tick)
        same++
      }
      return same
    })
    const slowest=Math.min(...all.map(p=>p.samples.size))*1000/elapsed
    gaps.sort((a,b)=>a-b)
    assert.ok(all.every(p=>p.link.sharedVehicles))
    assert.ok(mode==='driving'||all.every(p=>p.frame.game?.hits>0))
    assert.ok(mode==='football'||all.every(p=>p.frame.vehicles?.length===(mode==='mixed'?2:4)&&
      p.frame.vehicles.every(v=>v.travel>seconds*5)))
    assert.ok(commonTicks.every(count=>count>seconds*7)&&packed>0)
    assert.ok(slowest>(mode==='football'?14:8)&&down*8/elapsed<limits.kbps)
    if(mode==='mixed'){
      for(const group of groups)assert.ok(group[3].link.send({op:'alight'}))
      await until(()=>all.every(p=>p.frame.vehicles.every(v=>!v.passengers.length)))
    }
    return {mode,clients:all.length,seconds:round(elapsed/1000),minimumHz:round(slowest),
      gapP95ms:round(gaps[Math.floor(gaps.length*.95)]),longestGapMs:round(gaps.at(-1)),
      chargedDownKbps:round(down*8/elapsed),payloadUpKbps:round(up*8/elapsed),
      averageInputBytes:round(up/inputs),full,packed,commonTicks}
  }finally{
    for(const p of all)p.link.leave()
    await service.close()
  }
}
const original=globalThis.WebSocket
globalThis.window=globalThis
try{
  const results=[]
  for(const mode of ['football','driving','mixed'])results.push(await measure(mode))
  console.log(JSON.stringify({limits,results},null,2))
}finally{
  globalThis.WebSocket=original
  delete globalThis.window
}
