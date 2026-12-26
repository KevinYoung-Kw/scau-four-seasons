// SPDX-License-Identifier: MIT
import {strict as assert} from 'node:assert'
import {once,on} from 'node:events'
import test from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {WebSocket} from 'ws'
import {serverOptions} from '../scripts/rooms/game'
import {startServer} from '../scripts/rooms/server'
import {canJoin,isLobby,parseListings} from '../src/online/directory'

test('WAN limits are explicit, valid for two to six seats and never leak into a local game',()=>{
  const env={ROOM_MAX_ROOMS:'2',ROOM_SEATS:'4',ROOM_KBPS:'384',ROOM_DAILY_MIB:'512',ROOM_COMPACT_ONLY:'1'}
  assert.equal(serverOptions([],env).seatsPerRoom,4)
  assert.equal(serverOptions(['--files'],env).seatsPerRoom,undefined)
  assert.equal(serverOptions(['--game'],env).kbps,undefined)
  for(const n of ['0','1','7','NaN','3.5'])assert.throws(()=>serverOptions([],{ROOM_SEATS:n}))
  const item={id:'x'.repeat(16),title:'华山',topic:'walk',locked:false,seats:4,online:3,activity:'idle',capacity:4}
  const full=parseListings([item])!
  assert.equal(canJoin(full[0]),false,'reserved spot still counts')
  assert.ok(canJoin(parseListings([{...item,seats:3}])![0]))
  assert.equal(parseListings([{...item,capacity:3}]),undefined)
  assert.equal(parseListings([{...item,capacity:null}]),undefined)
  const lobby={title:item.title,topic:item.topic,open:true,locked:false,owner:'p1'}
  assert.ok(isLobby({...lobby,capacity:4}))
  assert.ok(!isLobby({...lobby,capacity:9}))
  assert.ok(isLobby(lobby))
})

test('two independent public rooms of four keep rejoin priority and refuse overflow without disturbing peers',{timeout:10000},async t=>{
  const server=await startServer({port:0,seatsPerRoom:4,maxRooms:2,kbps:384,dailyMiB:512,compactOnly:true})
  t.after(()=>server.close())
  async function open(fields:Record<string,unknown>={}){
    const ws=new WebSocket('ws://127.0.0.1:'+server.port+'/room')
    const messages=on(ws,'message')
    const next=async()=>JSON.parse(String((await messages.next()).value[0]))
    await once(ws,'open')
    ws.send(JSON.stringify({type:'hello',v:2,mods:[],world:'room-limits',...fields}))
    return {ws,next,ack:await next()}
  }
  const groups=[]
  for(let i=0;i<2;i++){
    const host=await open({make:'walk'})
    const frame=await host.next()
    assert.equal(frame.frame.lobby.capacity,4)
    const all=[host]
    for(let j=0;j<3;j++)all.push(await open({invite:host.ack.invite}))
    assert.ok(all.every(p=>p.ack.type==='welcome'))
    groups.push(all)
  }
  const list=(await open({type:'list'})).ack
  const rows=parseListings(list.rooms)!
  assert.equal(rows.length,2)
  assert.ok(rows.every(r=>r.capacity===4&&!canJoin(r)))
  const {invite,resume,id}=groups[0][3].ack
  assert.equal((await open({invite})).ack.code,'full')
  assert.equal((await open({listing:rows[0].id})).ack.code,'full')
  assert.equal((await open()).ack.code,'busy')
  groups[0][3].ws.terminate()
  await delay(70)
  assert.equal((await open({invite})).ack.code,'full')
  const returned=await open({invite,resume})
  assert.equal(returned.ack.id,id)
  assert.equal((await returned.next()).frame.lobby.capacity,4)
  assert.ok(groups[1].every(p=>p.ws.readyState===WebSocket.OPEN))
  returned.ws.send(JSON.stringify({type:'bye'}))
  await once(returned.ws,'close')
  assert.equal((await open({invite})).ack.type,'welcome')
})

test('hosted rooms reserve a silent seat within two 4s heartbeat windows, even without a close event',{timeout:13000},async t=>{
  const server=await startServer({port:0,compactOnly:true,seatsPerRoom:4,maxRooms:2,kbps:384})
  t.after(()=>server.close())
  const address='ws://127.0.0.1:'+server.port+'/room'
  async function join(options:{invite?:string,resume?:string}={},autoPong=true){
    const ws=new WebSocket(address,{autoPong})
    const messages=on(ws,'message',{close:['close']})
    const next=async()=>JSON.parse(String((await messages.next()).value[0]))
    await once(ws,'open')
    ws.send(JSON.stringify({type:'hello',v:2,world:'room-heartbeat',mods:[],...options}))
    const ack=await next()
    assert.equal(ack.type,'welcome')
    return {ack,ws}
  }
  const host=await join()
  const guest=await join({invite:host.ack.invite},false)
  const {id,invite,resume}=guest.ack
  const ping=once(guest.ws,'ping')
  const closed=once(guest.ws,'close')
  await ping
  assert.equal(guest.ws.readyState,WebSocket.OPEN)
  await closed
  assert.equal(host.ws.readyState,WebSocket.OPEN)
  const again=await join({invite,resume})
  assert.equal(again.ack.id,id)
  assert.notEqual(again.ack.resume,resume)
})
