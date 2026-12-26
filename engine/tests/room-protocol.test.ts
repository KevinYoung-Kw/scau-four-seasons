// SPDX-License-Identifier: MIT
import {strict as assert} from 'node:assert'
import test, {type TestContext} from 'node:test'
import {once,on} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {WebSocket} from 'ws'
import {startServer} from '../scripts/rooms/server'
import {Traffic,serviceLimits} from '../scripts/rooms/traffic'
import {RoomStream} from '../scripts/rooms/stream'
import {courtProtocol,expandDelta,fields} from '../src/online/stream'
import {invitation,startingAddress} from '../src/online/labels'
import {sharedAddress,endpoint,validFrame} from '../src/online/link'
import type {RoomFrame} from '../src/online/types'

const origin='https://kevinyoung-kw.github.io'
const world='ws2.campus.test'
const hello={type:'hello',v:2,world,mods:[]}
const timeout={timeout:6000}

async function fixture(t:TestContext,compactOnly=true) {
  const server=await startServer({port:0,origins:[origin],maxRooms:1,compactOnly,kbps:768,resumeMs:2000})
  t.after(()=>server.close())
  return async function open(start:unknown,protocol?:string){
    const ws=new WebSocket('ws://127.0.0.1:'+server.port+'/room',protocol?[protocol]:[],{origin})
    const messages=on(ws,'message')
    await once(ws,'open')
    const send=(msg:unknown)=>ws.send(JSON.stringify(msg))
    const read=async()=>JSON.parse(String((await messages.next()).value[0]))
    send(start)
    return {ws,send,read,reply:await read()}
  }
}

test('public address and QR invitations are scoped to the exact site and carry no join credentials beyond the invitation',()=>{
  const site=new URL(origin+'/scau-wushan/play.html?discard=1#discard')
  const invite='a'.repeat(32)
  assert.equal(startingAddress(site),sharedAddress)
  assert.equal(endpoint(sharedAddress),sharedAddress)
  assert.deepEqual(invitation(site,sharedAddress,invite),{
    web:true,self:false,qr:true,value:origin+'/scau-wushan/play.html#room='+invite})
  assert.equal(startingAddress(new URL(origin+'/other/play.html')),'')
  assert.equal(startingAddress(new URL('https://other.github.io/scau-wushan/play.html')),'')
  for(const suffix of ['?query=1','#hash','/'])assert.throws(()=>endpoint(sharedAddress+suffix))
  assert.equal(invitation(site,'wss://example.org/room',invite).web,false)
})

test('WAN rejects legacy frames, missing mods and out-of-order compact poses. Explicit LAN support remains',timeout,async t=>{
  const open=await fixture(t)
  assert.equal((await open({type:'hello',v:1,world})).reply.code,'version')
  assert.equal((await open({type:'hello',v:2,world})).reply.code,'version')
  assert.equal((await open({...hello,mods:[{}]})).reply.code,'pack_invalid')
  const client=await open(hello)
  assert.equal(client.reply.type,'welcome')
  assert.equal((await open(hello)).reply.code,'busy')
  client.send(['p',1,100,200,300,0,0,'foot'])
  let packet
  do {packet=await client.read()}while(packet.type==='frame')
  assert.equal(packet.code,'invalid')
  const lan=await fixture(t,false)
  const guest=await lan({type:'hello',world,v:1})
  assert.equal(guest.reply.type,'welcome')
  const host=await lan({...hello,invite:guest.reply.invite})
  assert.equal(host.reply.type,'welcome')
  assert.equal((await guest.read()).type,'frame')
  assert.equal((await guest.read()).type,'frame')
})

test('keyframes and ordered deltas reconstruct movement, appearance, reconnect and exit',timeout,async t=>{
  const open=await fixture(t)
  const host=await open(hello)
  const first=await host.read()
  assert.equal(first.type,'frame')
  const input={op:'pose',p:[100,1,458],yaw:.8,speed:1.5,mode:'foot',height:173,dye:'cocoa',attire:'sport'}
  host.send({type:'input',seq:1,input})
  const after=await host.read()
  assert.equal(after.frame.actors[0].dye,'cocoa')
  host.send(['p',2,100310,1020,458151,-956,170,'foot'])
  host.send(['p',1,1,1,1,0,0,'foot'])
  const data=await host.read()
  const f=expandDelta(after.frame,data)
  assert.ok(validFrame(f))
  assert.equal(f.actors[0].dye,'cocoa')
  assert.deepEqual(f.actors[0].p,[100.31,1.02,458.151])
  assert.deepEqual(after.frame.actors[0].p,input.p)
  assert.ok(Buffer.byteLength(JSON.stringify(data))<100)
  const {id,invite,resume}=host.reply
  host.ws.terminate()
  await delay(55)
  const again=await open({...hello,invite,resume})
  assert.equal(again.reply.id,id)
  assert.notEqual(again.reply.resume,resume)
  assert.equal((await again.read()).type,'frame')
  again.send({type:'bye'})
  await once(again.ws,'close')
  assert.equal((await open({...hello,invite})).reply.code,'invite')
})

test('stream has idle heartbeat, deterministic keyframe, atomic commit and explicit game removal',()=>{
  const base:RoomFrame={tick:3,actors:[{id:'p1',name:'青禾',p:[1,0,2],speed:0,yaw:1,mode:'badminton'}],
    events:[],game:{sport:'badminton',players:['p1'],time:1,phase:'live',score:[0,0],ball:[0,1,2],
      velocity:[1,2,3],serve:0,hits:1,hint:'接球'}}
  const s=new RoomStream()
  const start=s.prepare(base)!
  assert.equal(start.delta,undefined)
  start.commit()
  assert.equal(s.prepare({...base,tick:6}),undefined)
  assert.ok(s.prepare({...base,tick:27})?.delta)
  const next=structuredClone(base)
  next.tick=30
  next.game!.ball[0]=.1234
  next.game!.time++
  next.missing=['p1']
  const sent=s.prepare(next)!
  assert.equal(sent.base,3)
  const received=expandDelta(base,JSON.parse(sent.delta!))
  assert.ok(validFrame(received))
  assert.equal(received.game!.ball[0],.123)
  assert.equal(base.game!.ball[0],0)
  sent.commit()
  const end={...next,tick:33,game:undefined,missing:undefined}
  const done=s.prepare(end)!
  assert.equal(done.base,30)
  const last=expandDelta(received,JSON.parse(done.delta!))
  assert.ok(validFrame(last))
  assert.ok(!('missing' in last)&&!('game' in last))
  done.commit()
  assert.equal(s.prepare({...end,tick:903})?.delta,undefined)
  next.actors[0].attire='sky'
  assert.equal(s.prepare({...next,tick:36})?.delta,undefined)
})

test('court updates roll the event queue forward without replaying it or re-sending a team',()=>{
  const events:RoomFrame['events']=Array.from({length:8},(_,id)=>({id,at:id*3,kind:'kick',text:'传球'+id}))
  const base:RoomFrame={tick:30,actors:[{id:'p1',name:'青禾',p:[1,0,2],speed:0,yaw:0,mode:'football'}],events}
  const original=structuredClone(base)
  const stream=new RoomStream()
  stream.prepare(base)!.commit()
  const next=structuredClone(base)
  next.tick=33
  next.events.shift()
  next.events.push({id:8,at:33,kind:'line',text:'这边！'})
  Object.assign(next.actors[0],{action:'wave',actionId:1,speed:1})
  const one=stream.prepare(next)!
  assert.equal(one.delta,undefined)
  assert.ok(!one.court!.includes('传球'))
  assert.deepEqual(expandDelta(base,JSON.parse(one.court!)),next)
  assert.deepEqual(base,original)
  const current=structuredClone(next)
  current.tick=36
  delete current.actors[0].action
  current.events=current.events.slice(3)
  // The unsent tick must not become the new baseline.
  const two=stream.prepare(current)!
  assert.equal(two.base,30)
  assert.deepEqual(expandDelta(base,JSON.parse(two.court!)),current)
  two.commit()
  const final={...current,tick:39,events:[]}
  const last=stream.prepare(final)!
  assert.deepEqual(expandDelta(current,JSON.parse(last.court!)),final)
  assert.deepEqual(expandDelta(current,JSON.parse(last.delta!)),final)
  const e=fields.indexOf('events')
  for(const actions of [null,{},[[0,'run',0]],[[0,'kick',-1]],[[0,'wave',1],[0,'kick',2]],[[1,'wave',1]]])
    assert.equal(expandDelta(base,['a',30,33,[],[],actions]),undefined)
  for (const patch of [[],[-1],[9],[1.5],[0,...events]])
    assert.equal(expandDelta(base,['a',30,33,[],[[e,patch]],[]]),undefined)
  assert.deepEqual(base,original)
})

test('only readers that negotiated court updates get action patches in a mixed room',timeout,async t=>{
  const open=await fixture(t)
  const a=await open(hello,courtProtocol), b=await open({...hello,invite:a.reply.invite})
  assert.equal(a.ws.protocol,courtProtocol)
  assert.equal(b.ws.protocol,'')
  a.send({type:'input',seq:1,input:{op:'pose',p:[100,0,450],yaw:0,speed:0,mode:'foot'}})
  const waitFor=async(peer:typeof a,wave:boolean)=>{
    let frame:RoomFrame|undefined
    for(;;){
      const msg=await peer.read()
      frame=msg.type==='frame'?msg.frame:expandDelta(frame,msg)
      assert.ok(validFrame(frame))
      if(frame.actors.length===1 && !!frame.actors[0].action===wave)return {msg,frame}
    }
  }
  const [left,right]=await Promise.all([waitFor(a,false),waitFor(b,false)])
  assert.deepEqual(left.frame.actors,right.frame.actors)
  a.send({type:'input',seq:2,input:{op:'wave'}})
  async function gesture(peer:typeof a,frame:RoomFrame){
    for(;;){
      const msg=await peer.read()
      const next=msg.type==='frame'?msg.frame:expandDelta(frame,msg)
      assert.ok(validFrame(next))
      if(next.actors[0].action==='wave')return {msg,next}
      frame=next
    }
  }
  const [fast,ordinary]=await Promise.all([gesture(a,left.frame),gesture(b,right.frame)])
  assert.equal(fast.msg[0],'a')
  assert.equal(ordinary.msg.type,'frame')
  assert.deepEqual(fast.next,ordinary.next)
})

test('invalid deltas never mutate an older baseline',()=>{
  const base:RoomFrame={tick:3,actors:[{id:'p1',name:'青禾',p:[1,0,2],speed:0,yaw:0,mode:'foot'}],events:[]}
  const snapshot=structuredClone(base)
  for(const msg of [['d',1,6,[],[]],['d',3,3,[],[]],['d',3,6,[[1,0,0,0,0,0]],[]],['d',3,6,[[0,1,2,3,4,-1]],[]],
    ['d',3,6,[],[[4,[]],[4,[]]]],['d',3,6,[],[[5,null]]],['d',3,6,[],[[6,[0,0,1,2,3,4,5]]]],['d',3,6,[],[['__proto__',{}]]]])
    assert.equal(expandDelta(base,msg),undefined)
  assert.deepEqual(base,snapshot)
})

test('service budget is shared, time-based, survives restart and never retains a user or room identifier',t=>{
  const dir=mkdtempSync(join(tmpdir(),'room-traffic-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'traffic.json')
  const o=serviceLimits({ROOM_KBPS:'768',ROOM_DAILY_MIB:'2',ROOM_BUDGET_FILE:file,ROOM_COMPACT_ONLY:'1',ROOM_MAX_ROOMS:'3'})
  assert.deepEqual(o,{kbps:768,dailyMiB:2,budgetFile:file,compactOnly:true,maxRooms:3})
  const traffic=new Traffic(o,0,0)
  assert.ok(traffic.take(32768,0,0))
  assert.ok(!traffic.take(100,0,0))
  assert.ok(traffic.take(96,1,0))
  assert.ok(traffic.interval(4096,3)>traffic.interval(4096,1))
  assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),{day:0,bytes:1048576})
  const after=new Traffic(o,0,0)
  assert.ok(after.take(128,1,0))
  const reboot=new Traffic(o,0,0)
  assert.ok(reboot.exhausted(0))
  assert.ok(!reboot.take(1,10000,0))
  assert.ok(reboot.take(1,20000,86400000))
  assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),{day:1,bytes:1048576})
  for(const bad of [{ROOM_KBPS:'90'},{ROOM_COMPACT_ONLY:'true'},{ROOM_MAX_ROOMS:'0'},
    {ROOM_DAILY_MIB:'1',ROOM_BUDGET_FILE:'relative'},{ROOM_BUDGET_FILE:file}])assert.throws(()=>serviceLimits(bad))
})
