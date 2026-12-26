// SPDX-License-Identifier: MIT
import {strict as assert} from 'node:assert'
import test,{type TestContext} from 'node:test'
import {button,PadState,type PadButton} from '../src/app/gamepad'
import {MatchControls} from '../src/online/input'
import type {CourtInput,RoomActor,Sport,Stroke} from '../src/online/types'

function court(t:TestContext,mode:Sport='badminton'){
  let now=0,active=true
  t.mock.method(performance,'now',()=>now)
  const athlete:RoomActor={id:'me',name:'球手',mode,team:0,p:[0,0,0],yaw:0,speed:0}
  const pad={classList:{toggle(){}},firstElementChild:{style:{}}} as unknown as HTMLElement
  const actions={setPointerCapture(){}} as unknown as HTMLElement
  const sent:CourtInput[]=[]
  const controls=new MatchControls(pad,actions,()=>active?athlete:undefined,cmd=>sent.push(cmd))
  const key=(code:string,down=true,repeat=false)=>controls.key({code,type:down?'keydown':'keyup',repeat} as KeyboardEvent)
  let prior=new PadState()
  const gamepad=(...down:PadButton[])=>{
    const buttons=Array.from({length:16},()=>({value:0,pressed:false,touched:false}))
    for(const name of down)buttons[button[name]].pressed=true
    prior=new PadState({mapping:'standard',connected:true,index:0,axes:[0,0,0,0],buttons},prior)
    controls.controller(prior)
  }
  function touch(pointerId:number,stroke:Stroke='primary'){
    const e={pointerId,preventDefault(){},target:{closest:()=>({dataset:{stroke}})}} as unknown as PointerEvent
    actions.onpointerdown!(e)
    return {end:()=>actions.onpointerup!(e),cancel:()=>actions.onpointercancel!(e),lost:()=>actions.onlostpointercapture!(e)}
  }
  return {controls,athlete,key,gamepad,touch,setActive:(value:boolean)=>{active=value},wait:(ms:number)=>{now+=ms},
    shots:()=>sent.filter(s=>s.key)}
}
test('racket / service is immediate, lifts use release-time aim and hold at full power',t=>{
  const {controls,key,wait,shots,athlete}=court(t)
  controls.birdPhase='serve'
  key('KeyJ')
  assert.equal(shots()[0].key,'primary')
  controls.birdPhase='rally'
  key('KeyJ',false)
  assert.equal(shots().length,1)
  for(const [time,force] of [[0,.05],[84,.2],[210,.5],[336,.8],[420,1],[2400,1]]){
    const before=shots().length
    key('Space');wait(time);key('Space',true,true)
    assert.equal(controls.power,force)
    key('KeyD');controls.push()
    assert.equal(shots().length,before)
    key('Space',false);key('KeyD',false)
    assert.deepEqual(shots().at(-1),{op:'play',x:0,z:-1,fast:false,key:'primary',power:force})
    assert.equal(shots().length,before+1)
    assert.equal(controls.power,0)
  }
  athlete.team=1
  key('KeyJ');key('KeyD');key('KeyJ',false)
  assert.equal(shots().at(-1)?.z,1)
})
test('racket / a deliberate smash or drop replaces the lift, key-up never replays a cancelled shot',t=>{
  const {controls,key,shots,setActive}=court(t)
  key('KeyJ');key('KeyK');key('KeyJ',false);key('KeyK',false)
  key('Space');key('KeyR');key('Space',false);key('KeyR',false)
  key('KeyJ');controls.reset();key('KeyJ',false)
  key('KeyJ');controls.birdPhase='stopped';controls.birdPhase='serve';key('KeyJ',false)
  controls.birdPhase='rally'
  key('KeyJ');setActive(false);controls.reset();setActive(true);key('KeyJ',false)
  assert.deepEqual(shots().map(s=>s.key),['power','short'])
})
test('racket / pointer ownership, cancellation and gamepad handover are independent',t=>{
  const {controls,gamepad,touch,key,wait,shots}=court(t)
  const first=touch(0)
  wait(210);touch(2).end();gamepad();controls.releasePad()
  assert.equal(controls.power,.5)
  first.end();first.lost()
  const next=touch(7)
  next.lost();next.end()
  const last=touch(8)
  last.cancel();last.end()
  gamepad('a');wait(420);gamepad('a')
  assert.equal(shots().length,1)
  assert.equal(controls.power,1)
  gamepad();gamepad()
  gamepad('a');controls.releasePad();gamepad()
  key('KeyJ');controls.releasePad();key('KeyJ',false)
  gamepad('a');gamepad('b');gamepad();gamepad('x')
  assert.deepEqual(shots().map(s=>[s.key,s.power]),[
    ['primary',.5],['primary',1],['primary',.05],['power',undefined],['short',undefined]])
})
test('racket / football keeps instant passes and its own shot power, minimum and timing',t=>{
  const {controls,key,wait,gamepad,touch,shots}=court(t,'football')
  key('KeyJ');key('KeyR');key('KeyO');key('KeyI')
  key('KeyK');wait(355);key('KeyK',false)
  gamepad('b');gamepad();gamepad('a');gamepad()
  const shot=touch(2,'power')
  wait(710);shot.end()
  touch(4,'power').cancel();controls.reset()
  assert.deepEqual(shots().map(s=>s.key),['primary','short','short','through','power','power','primary','power'])
  assert.deepEqual(shots().filter(s=>s.key==='power').map(s=>s.power),[.5,.38,1])
})
