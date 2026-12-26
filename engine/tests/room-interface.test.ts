// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {invitation,place,roomOccupancy,startingAddress} from '../src/online/labels'
import {friends,gathering,parcelUI} from '../src/online/layout'
import {PassingDialogue,passingPrompt} from '../src/online/dialogue'
import {roomCue} from '../src/online/audio'
import {MatchControls} from '../src/online/input'
import {RATE,type CourtInput,type RoomActor,type RoomFrame} from '../src/online/types'
import {stops} from '../src/online/venues'

const key='a'.repeat(32)
const host:RoomActor={id:'p1',name:'榕风',p:stops.west.point,yaw:0,speed:0,mode:'foot'}
const guest:RoomActor={...host,id:'p2',name:'木棉'}
const frame=():RoomFrame=>({actors:[host,guest],events:[],tick:0})

test('room shortcut follows advertised capacity, excludes bots and hides on leaving',()=>{
  const f=frame()
  assert.equal(roomOccupancy(f),'2 / 6')
  f.actors.push({...host,id:'coach',bot:true})
  f.lobby={owner:host.id,title:'东区北场',topic:'walk',locked:false,open:true,capacity:4}
  assert.equal(roomOccupancy(f),'2 / 4')
  f.lobby.capacity=3
  assert.equal(roomOccupancy(f),'2 / 3')
  f.actors=f.actors.filter(a=>a.bot)
  assert.equal(roomOccupancy(f),'')
})

test('room UI / a scannable invite always points to the same playable origin, with a fresh fragment',()=>{
  const lan=new URL('http://192.168.1.10:5500/?debug=1#campus.main')
  const service=startingAddress(lan)
  assert.equal(place(service,lan),'局域网')
  assert.deepEqual(invitation(lan,service,key),{value:lan.origin+'/#room='+key,web:true,self:false,qr:true})
  const local=new URL('http://127.0.0.1:5500/')
  assert.deepEqual(invitation(local,startingAddress(local),key),{value:local.href+'#room='+key,web:true,self:true,qr:false})
  const secure=new URL('https://example.org/field/play.html?settings')
  assert.equal(invitation(secure,startingAddress(secure),key).value,'https://example.org/field/play.html#room='+key)
})
test('room UI / offline files, separate services and static pages share only a room code',()=>{
  const detached={value:key,web:false,self:false,qr:false}
  for(const address of ['file:///tmp/wushan.html','http://localhost:4187/']){
    const loc=new URL(address)
    assert.deepEqual(invitation(loc,startingAddress(loc),key),detached)
  }
  for(const host of ['wushan.kw-aigc.cn','kevinyoung-kw.github.io']){
    const site=new URL('https://'+host+'/play.html')
    assert.equal(startingAddress(site),'')
    assert.deepEqual(invitation(site,'wss://room.example.org/room',key),detached)
  }
  assert.deepEqual(invitation(new URL('http://192.168.0.8:4188/'),'ws://192.168.0.9:4188/room',key),detached)
})
test('room UI / a countdown keeps actions stable and seats stop accepting at lock',()=>{
  const f=frame()
  f.offer={host:host.id,ends:10*RATE,format:'versus',sport:'badminton',ready:[],extra:[]}
  const invite=gathering(f,guest.id)
  assert.match(invite,/data-wl="accept"/)
  assert.match(invite,/data-wl="decline"/)
  assert.match(gathering(f,host.id),/data-wl="cancel"/)
  f.tick=4*RATE
  assert.equal(gathering(f,guest.id),invite)
  f.offer.lockAt=f.tick
  assert.doesNotMatch(gathering(f,guest.id),/data-wl="accept"/)
  f.offer.guest=guest.id
  assert.match(gathering(f,guest.id),/正在前往球场/)
  assert.doesNotMatch(gathering(f,'p3'),/data-wl="accept"/)
})
test('room UI / a spoken invitation waits for dialogue space, expires once and can be reopened from the room',()=>{
  const f=frame(),call=new PassingDialogue()
  f.offer={host:host.id,ends:60*RATE,format:'versus',sport:'badminton',ready:[],extra:[]}
  const prompt=passingPrompt(f,guest.id,guest.p,false)
  assert.equal(call.update(prompt,0,false),undefined)
  const line=call.update(prompt,12500,true)
  assert.equal(line?.name,'阿澄')
  assert.match(line!.text,/榕风.*羽毛球/)
  assert.equal(line?.answers.length,2)
  f.tick=18*RATE
  assert.equal(call.update(passingPrompt(f,guest.id,guest.p,false),16500,true),line)
  assert.equal(call.update(prompt,22501,true),undefined)
  assert.match(gathering(f,guest.id),/data-wl="accept"/)
  call.update(undefined,23000,true)
  assert.ok(call.update(prompt,23200,true))
  call.dismiss()
  assert.equal(call.update(prompt,23300,true),undefined)
  f.offer.guest=guest.id
  assert.equal(passingPrompt(f,guest.id,guest.p,false),undefined)
  assert.equal(passingPrompt(f,'p3',guest.p,false),undefined)
})
test('room UI / another player can receive a parcel only while nearby and the handoff is live',()=>{
  const f=frame()
  f.parcel={holder:host.id,first:host.id,since:0}
  assert.equal(passingPrompt(f,host.id,host.p,false)?.choices?.[0],'offer')
  assert.equal(passingPrompt(f,guest.id,guest.p,false),undefined)
  f.parcel.offerUntil=10
  assert.equal(passingPrompt(f,guest.id,guest.p,false)?.choices?.[0],'receive')
  assert.equal(passingPrompt(f,guest.id,stops.steps.point,false),undefined)
})
test('room UI / the roster excludes substitutes and keeps untrusted labels inert in every view',()=>{
  const f=frame(),p=host.p
  f.actors=[{...host,name:'<span onclick="">怪&</span>'},guest,{...guest,id:'n',name:'自动补位',bot:true}]
  f.missing=[host.id]
  f.lobby={owner:host.id,open:false,locked:false,title:'榕树下',topic:'walk'}
  const list=friends(f,guest.id,p)
  assert.match(list,/重连中/);assert.match(list,/房主/);assert.doesNotMatch(list,/自动补位/)
  f.offer={host:host.id,ends:10*RATE,format:'versus',sport:'football',ready:[],extra:[]}
  f.parcel={holder:host.id,first:host.id,offerUntil:32,since:0}
  for(const body of [list,gathering(f,guest.id),parcelUI(f,guest.id,p)]){
    assert.match(body,/&lt;span onclick=/);assert.doesNotMatch(body,/<span onclick=/)
  }
})
test('room UI / the handoff action follows the actual carrier and the location',()=>{
  const f=frame(),p=host.p
  assert.doesNotMatch(parcelUI(f,host.id,stops.steps.point),/data-wl="take"/)
  assert.match(parcelUI(f,host.id,stops.steps.point),/data-wl="west"/)
  assert.match(parcelUI(f,host.id,p),/data-wl="take"/)
  f.parcel={holder:host.id,first:host.id,since:0}
  assert.match(parcelUI(f,host.id,p),/data-wl="offer"/)
  f.parcel.offerUntil=10
  assert.match(parcelUI(f,guest.id,p),/data-wl="receive"/)
  f.parcel={holder:guest.id,first:host.id,accepted:guest.id,since:10}
  assert.doesNotMatch(parcelUI(f,host.id,stops.steps.point),/data-wl="deliver"/)
  assert.match(parcelUI(f,guest.id,stops.steps.point),/data-wl="deliver"/)
})
test('room UI / cancelling a shot never fires a stale key-up, both long-pass bindings work',()=>{
  const stick={classList:{toggle(){}},firstElementChild:{style:{}}} as unknown as HTMLElement
  const input:CourtInput[]=[]
  const controls=new MatchControls(stick,{} as HTMLElement,()=>({...host,team:0,mode:'football'}),c=>input.push(c))
  const key=(code:string,type='keydown')=>controls.key({code,type} as KeyboardEvent)
  key('KeyK');assert.ok(controls.power>0)
  controls.reset();key('KeyK','keyup')
  assert.equal(controls.power,0);assert.equal(input.length,0)
  key('KeyR');key('KeyO')
  assert.deepEqual(input.map(i=>i.key),['short','short'])
  key('KeyK');key('KeyK','keyup')
  assert.equal(input.at(-1)?.key,'power')
})
test('room UI / subtle session cues are independent of the game simulation',()=>{
  const cue=roomCue('invite',70),other=roomCue('arrival',83)
  assert.equal(cue.tick,70)
  assert.equal(cue.label,'room.invite')
  assert.notDeepEqual(cue.parts,other.parts)
  assert.ok(cue.parts.every(n=>n.duration+n.delay<.4&&n.level<=.04))
})
