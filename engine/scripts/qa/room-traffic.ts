// SPDX-License-Identifier: MIT
// Compare identical six-seat WebSocket runs. Local loopback only. No rooms
// or credentials on a live service are used by this benchmark.
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {WebSocket} from 'ws'
import {startServer} from '../rooms/server'
import {expandDelta} from '../../src/online/stream'
import {validFrame} from '../../src/online/link'
import type {RoomFrame} from '../../src/online/types'

const seconds=Number(process.env.QA_SECONDS||'6')
assert.ok(Number.isInteger(seconds)&&seconds>=3&&seconds<=120)
type Peer={ws:WebSocket, last?:RoomFrame, seq:number, received:number, prev?:number}
const kbps=384, slots=2
async function measure(v:1|2, rooms=1){
  const seats=rooms>1?4:6
  const server=await startServer({port:0,...(rooms>1&&{kbps,maxRooms:slots,seatsPerRoom:seats,compactOnly:true})})
  const peers:Peer[]=[]
  let recording=false, down=0, up=0, deltas=0, full=0
  const gaps:number[]=[]
  const send=(ws:WebSocket,o:unknown)=>{
    const text=JSON.stringify(o)
    if(recording)up+=Buffer.byteLength(text)
    ws.send(text)
  }
  function pose(peer:Peer,i:number,step:number) {
    // 12.5 inputs/s while moving, one appearance refresh every 2.24s.
    if(step===0||v===1||step%28===1)
      return send(peer.ws,{type:'input',seq:++peer.seq,input:{op:'pose',p:[97+i+step*.12,.12,467+i],
        yaw:.45,speed:step?1.5:0,mode:'foot',height:172,hair:'day',attire:'canvas',look:'school',dye:'sky'}})
    send(peer.ws,['p',++peer.seq,97000+i*1000+step*120,120,467000+i*1000,450,150,'foot'])
  }
  try {
    for(let r=0;r<rooms;r++){
      let invite:string|undefined
      for(let n=0;n<seats;n++){
        const ws=new WebSocket('ws://127.0.0.1:'+server.port+'/room')
        await once(ws,'open')
        const p:Peer={ws,seq:0,received:0}
        peers.push(p)
        const welcome=once(ws,'message')
        ws.on('message',raw=>{
          const msg=JSON.parse(raw.toString())
          if(msg.type==='welcome')return
          const f=msg.type==='frame'?msg.frame:expandDelta(p.last,msg)
          assert.ok(validFrame(f),'every broadcast must be reconstructible')
          p.last=f
          if(!recording)return
          const now=performance.now()
          if(p.prev!==undefined)gaps.push(now-p.prev)
          p.prev=now
          p.received++
          down+=Buffer.byteLength(raw.toString())
          if(msg.type==='frame')full++
          else deltas++
        })
        send(ws,{type:'hello',v,world:'benchmark.1',invite,...(v===2&&{mods:[]})})
        const result=JSON.parse((await welcome)[0].toString())
        assert.equal(result.type,'welcome')
        invite=result.invite
        pose(p,n,0)
      }
    }
    await delay(800)
    async function phase(walk:boolean) {
      const start=performance.now(), cpu=process.cpuUsage()
      full=deltas=up=down=0
      gaps.length=0
      for(const p of peers){p.received=0;p.prev=undefined}
      recording=true
      const step=80
      for(let i=1;i<=seconds*1000/step;i++){
        peers.forEach((p,n)=>{
          if(walk||v===1||i%28===0)pose(p,n%seats,walk?i:0)
        })
        await delay(Math.max(1,start+i*step-performance.now()))
      }
      recording=false
      const elapsed=performance.now()-start, used=process.cpuUsage(cpu)
      for(const p of peers){
        assert.ok(p.last?.actors.length===seats&&p.received>0&&p.ws.readyState===WebSocket.OPEN)
        if(walk)assert.ok(p.last.actors.every(a=>a.p[0]>97+seconds))
      }
      const p95=gaps.sort((a,b)=>a-b)[Math.floor(gaps.length*.95)]
      return {rooms,seats,phase:walk?'walk':'idle',v,seconds:Math.round(elapsed)/1000,
        payloadKbpsOut:+(down*8/elapsed).toFixed(2),payloadKbpsIn:+(up*8/elapsed).toFixed(2),
        packets:full+deltas,deltas,full,gapP95ms:Math.round(p95),minFrames:Math.min(...peers.map(p=>p.received)),
        processCorePercent:+((used.user+used.system)/(10*elapsed)).toFixed(2),
        rssMiB:Math.round(process.memoryUsage().rss/1048576)}
    }
    const idle=await phase(false)
    const walk=await phase(true)
    return {idle,walk}
  }finally{
    for(const p of peers)p.ws.terminate()
    await server.close()
  }
}
const legacy=await measure(1), compact=await measure(2), busy=await measure(2,slots)
console.log(JSON.stringify({legacy,compact,busy},null,2))
assert.ok(compact.idle.payloadKbpsOut<legacy.idle.payloadKbpsOut*.1)
assert.ok(compact.walk.payloadKbpsOut<legacy.walk.payloadKbpsOut*.4)
assert.ok(busy.walk.payloadKbpsOut<kbps)
