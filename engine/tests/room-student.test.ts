// SPDX-License-Identifier: MIT
import {strict as assert} from 'node:assert'
import test from 'node:test'
import {on,once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {WebSocket} from 'ws'
import {startServer} from '../scripts/rooms/server'
import {availableNick,cleanNick,localNick,storeNick,suggestions,validNick} from '../src/online/names'
import {RoomGame} from '../src/online/room'
import {courtProtocol,expandDelta} from '../src/online/stream'
import {validFrame} from '../src/online/link'
import {venues} from '../src/online/venues'
import type {RoomFrame} from '../src/online/types'

const pose={op:'pose' as const,p:venues.badminton.point,yaw:0,speed:0,mode:'foot' as const}
const cat='早八的逃课小橘猫'
test('1024 campus nicknames and three distinct fresh choices per roll',()=>{
  const bag=new Set<string>()
  for(let i=0;i<32;i++)for(let j=0;j<32;j++){
    let n=0
    const choices=suggestions([],()=>[i/32,j/32][n++])
    assert.equal(new Set(choices).size,3)
    assert.ok(choices.every(x=>validNick(x)&&x.includes('的')))
    bag.add(choices[0])
  }
  assert.equal(bag.size,1024)
  assert.ok(bag.has(cat)&&bag.has('赶车的紫荆桥车神'))
  const prior=suggestions([],()=>0)
  assert.ok(suggestions(prior,()=>0).every(x=>!prior.includes(x)))
})
test('nicknames are local, never default to offline identity, and keep working without storage',()=>{
  const map=new Map([['wushan.student.1','{"alias":"不应自动公开"}']])
  const storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v)}}
  const initial=localNick(storage)
  assert.notEqual(initial,'不应自动公开')
  assert.equal(localNick(storage),initial)
  assert.equal(storeNick(cat,storage),true)
  assert.equal(localNick(storage),cat)
  assert.equal(map.get('wushan.student.1'),'{"alias":"不应自动公开"}')
  assert.equal(map.size,2)
  const blocked=()=>{throw Error('storage blocked')}
  assert.ok(validNick(localNick({getItem:blocked,setItem:blocked})))
  assert.equal(storeNick(cat,{setItem:blocked}),false)
})
test('validation counts Han characters, not bytes. Control characters, active markup and empty names are rejected',()=>{
  assert.equal(cleanNick('　Ａ站  小雨　'),'A站 小雨')
  for(const bad of ['','  ','   -','___',{},'abc\n','a\u202eb','a\u200db','<b>名字','12345678901',' a','\t五山','A  B',null])
    assert.equal(validNick(bad),false)
  assert.ok(validNick('𠮷吉十个字也可以用吧'))
  assert.equal(availableNick('Han',['han','HAN·2']),'Han·3')
})
test('same-name reservation survives reconnect. Live changes update the current match and coalesce rapid edits',()=>{
  const game=new RoomGame()
  const names=()=>game.frame().actors.map(a=>a.name)
  for(const id of ['a','b']){
    game.add(id)
    assert.ok(game.student(id,cat))
    game.input(id,pose)
  }
  assert.deepEqual(names(),[cat,cat+'·2'])
  assert.deepEqual(game.frame().events.map(e=>e.text),[cat+'来了',cat+'·2来了'])
  game.suspend('b')
  assert.ok(!game.student('b','偷换'))
  game.resume('b')
  game.input('a',{op:'ask',sport:'badminton',format:'versus'})
  game.input('b',{op:'accept'})
  for(const id of ['a','b']){game.input(id,pose);game.input(id,{op:'ready'})}
  const snapshot=structuredClone(game.frame().game)
  assert.equal(snapshot?.phase,'ready')
  assert.ok(game.student('a','赶车的紫荆桥车神'))
  assert.equal(names()[0],'赶车的紫荆桥车神')
  assert.deepEqual(game.frame().game,snapshot)
  assert.ok(game.student('b',cat))
  assert.equal(names()[1],cat+'·2')
  for(const value of ['阿青','大橘子','下课去西园'])assert.ok(game.student('a',value))
  assert.equal(names()[0],'赶车的紫荆桥车神')
  for(let i=0;i<121;i++)game.step()
  assert.equal(names()[0],'下课去西园')
  game.remove('a')
  assert.ok(game.student('b',cat))
  assert.equal(names()[0],cat+'·2')
  game.remove('b')
  game.add('c')
  assert.ok(game.student('c',cat))
  game.input('c',pose)
  assert.equal(names()[0],cat)
})

test('server binds names to the seat, supports old clients and keeps the directory private',{timeout:8000},async t=>{
  const room=await startServer({port:0,compactOnly:true,maxRooms:2,seatsPerRoom:4,kbps:384})
  t.after(()=>room.close())
  const world='ws2.campus.student'
  async function open(msg:object,fast=true){
    const ws=new WebSocket('ws://127.0.0.1:'+room.port+'/room',fast?[courtProtocol]:[])
    const iter=on(ws,'message')
    await once(ws,'open')
    const send=(packet:unknown)=>ws.send(JSON.stringify(packet))
    const next=async()=>JSON.parse(String((await iter.next()).value[0]))
    send({type:'hello',v:2,world,mods:[],...msg})
    const hello=await next()
    let seq=0
    const input=(input:unknown)=>send({type:'input',input,seq:++seq})
    let state:RoomFrame|undefined
    async function until(name:string){
      for(;;){
        const packet=await next()
        state=packet.type==='frame'?packet.frame:expandDelta(state,packet)
        assert.ok(validFrame(state))
        if(state.actors.some(a=>a.name===name))return state
      }
    }
    return {ws,next,hello,input,until}
  }
  const host=await open({make:'walk'})
  assert.equal(host.hello.student,true)
  host.input({op:'student',name:cat})
  host.input(pose)
  const initial=await host.until(cat)
  assert.equal(initial.lobby?.owner,host.hello.id)
  const directory=await open({type:'list'})
  assert.equal(directory.hello.rooms.length,1)
  assert.ok(!JSON.stringify(directory.hello).includes(cat))
  const {invite,resume,id}=host.hello
  const guest=await open({invite},false)
  guest.input(pose)
  assert.equal((await guest.until(cat)).lobby?.owner,id)
  host.input({op:'student',name:'小满'})
  assert.equal((await guest.until('小满')).actors.find(a=>a.name==='小满')?.id,id)
  host.ws.terminate()
  await wait(70)
  const again=await open({invite,resume})
  assert.equal(again.hello.id,id)
  assert.equal((await again.until('小满')).lobby?.owner,id)
  const invalid=await open({invite})
  invalid.input({op:'student',name:'冒名',id})
  let msg
  do{msg=await invalid.next()}while(msg.type!=='error')
  assert.equal(msg.code,'input')
})
