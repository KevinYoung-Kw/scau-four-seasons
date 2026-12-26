// SPDX-License-Identifier: MIT
import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {compile} from '../../src/content/compiler'
import {registerSurface} from '../../src/content/surface'
import {World} from '../../src/kernel/world'
import type {Vec} from '../../src/content/schema'
import {soundBatch} from '../../src/systems/soundBatch'
import {Game,blank} from '../src/sim'
import {MotionClock} from '../src/presentation'
import {pace} from '../src/locomotion'
import {reportFootfall} from '../src/footfalls'
import {site,h} from '../src/court'
import {fixture} from './fixture'

const ground=await fixture()
after(()=>ground.world.free())
const def=compile([{file:'audit',data:{schema:1,id:'steps',map:'steps',title:'Footfalls',spawn:'steps.start',entities:[
  {id:'steps.start',name:'Start',p:[745,h,556],anchor:{target:[744,h+1.6,556]}}
]}}],'steps')
registerSurface(def,ground.data)
const footsteps=(w:World)=>w.events.since(0,{subject:'player',type:'actor.footstep'}).events
function track(run:(f:ReturnType<typeof rig>)=>void){
  const r=rig()
  try{run(r)}finally{r.w.dispose()}
}
function rig(){
  const w=new World(def),clock=new MotionClock(),input=blank()
  const sounds:number[]=[],pins:{tick:number,foot:number,x:number,z:number}[]=[]
  const s=new Game(ground,k=>{
    if(['pavement','grass','run','pivot','crouch'].includes(k))sounds.push(w.state.tick)
  },undefined,false)
  const a=s.p
  s.onFootfall=(p,i)=>{
    if(p.id)return
    const pin=p.stride.feet[i]
    pins.push({tick:w.state.tick,foot:i,x:pin.x,z:pin.z})
    reportFootfall(w,p,i)
  }
  function place(x=site.start[0],z=site.start[1],yaw=site.start[2]){
    a.x=x;a.z=z;a.yaw=input.yaw=yaw;s.refresh()
    a.y=ground.floor(x,z,4.1);a.last=a.point()
    w.actor.p=[x,a.y,z];w.physics.place(w.actor.p)
  }
  place()
  w.movement={vehicle:()=>undefined,riding:()=>({phase:s.trip?'transfer':s.ride?'riding':'parked',speed:s.car.speed}),
    tick:()=>{
      clock.advance(()=>{s.step(input);input.actions=[]})
      const q:Vec=[a.x,a.y,a.z],prev=w.actor.p
      w.actor.p=q;w.actor.grounded=a.grounded
      w.actor.v=s.ride?[Math.sin(s.car.yaw)*s.car.speed,0,Math.cos(s.car.yaw)*s.car.speed]:[a.vx,a.vy,a.vz]
      w.physics.ensure(q);w.physics.follow(q)
      return [q[0]-prev[0],q[1]-prev[1],q[2]-prev[2]]
    }}
  return {w,s,input,place,sounds,pins}
}
test('footfalls / one audited strike per audible pin at 60 Hz in the 90 Hz world',()=>{
  for(const run of [false,true])track(({w,input,sounds,pins,place})=>{
    place(745,556,-Math.PI/2)
    input.run=run;input.move=1
    w.advance(270)
    const hits=footsteps(w)
    assert(hits.length>=5)
    assert.deepEqual(hits.map(e=>e.tick),sounds)
    assert.deepEqual(soundBatch(w,hits),[])
    for(const [i,e] of hits.entries()){
      const pin=pins[i],at=e.data!.at as Vec
      assert(e.target&&e.origin==='physics')
      assert.equal(e.data!.foot,pin.foot?'right':'left')
      assert.equal(at[0],pin.x);assert.equal(at[2],pin.z)
      if(i>1){
        const speed=run?pace.run:pace.walk
        assert(Math.abs(Number(e.data!.speed)-speed)<.005)
        assert(Math.abs(Number(e.data!.longitudinal)-speed)<.005)
        assert(Math.abs(Number(e.data!.lateral))<.005)
      }
    }
    const npc={...hits[0],subject:'resident',type:'resident.footstep',data:{...hits[0].data,at:w.actor.p}}
    assert.equal(soundBatch(w,[hits[0],npc]).length,1)
  })
})
test('footfalls / approach steps survive, moving seats never become walking contacts',()=>{
  track(({w,s,input,sounds})=>{
    input.actions=['use']
    for(let i=0;i<540&&!s.ride;i++)w.step()
    assert(s.ride)
    assert(sounds.length>0,'actual approach contacts required')
    assert.deepEqual(footsteps(w).map(e=>e.tick),sounds)
    const before=sounds.length
    input.move=1
    w.advance(120)
    assert(Math.abs(s.car.speed)>1)
    assert.equal(footsteps(w).length,before)
    assert.equal(sounds.length,before)
  })
})
test('footfalls / interrupted entry restores ordinary walking contacts',()=>{
  track(({w,s,input,sounds})=>{
    input.actions=['use']
    for(let i=0;i<320&&(s.trip?.progress??0)<.56;i++)w.step()
    assert(s.trip&&s.trip.progress>=.56&&!s.ride)
    input.actions=['cancel']
    for(let i=0;i<360&&s.trip;i++)w.step()
    assert(!s.onBoard&&s.events.some(e=>e.name==='transfer.cancel'))
    const count=sounds.length
    input.yaw=s.p.yaw+Math.PI;input.move=1
    w.advance(180)
    assert(sounds.length>count)
    assert.deepEqual(footsteps(w).map(e=>e.tick),sounds)
  })
})
test('footfalls / jumping suppresses contacts in the air and resumes after landing',()=>{
  track(({w,s,input,sounds,place})=>{
    place(745,556,-Math.PI/2)
    input.move=1
    w.advance(90)
    input.actions=['jump']
    for(let i=0;i<105&&s.p.grounded;i++)w.step()
    assert(!s.p.grounded)
    const first=sounds.length
    for(let i=0;i<180&&!s.p.grounded;i++)w.step()
    assert(s.p.grounded)
    assert.equal(sounds.length,first)
    assert.equal(footsteps(w).length,first)
    w.advance(153)
    assert(sounds.length>first)
    assert.deepEqual(footsteps(w).map(e=>e.tick),sounds)
  })
})
test('footfalls / rear entry, waiting and exit preserve only the walking approach',()=>{
  track(({w,s,input,sounds})=>{
    input.actions=['rear']
    for(let i=0;i<540&&!s.ride;i++)w.step()
    assert(s.ride&&s.rear)
    const count=sounds.length
    assert.deepEqual(footsteps(w).map(e=>e.tick),sounds)
    w.advance(90)
    assert.equal(sounds.length,count)
    input.actions=['use'];w.step()
    for(let i=0;i<540&&s.onBoard;i++)w.step()
    assert(!s.onBoard)
    assert.deepEqual(footsteps(w).map(e=>e.tick),sounds)
  })
})
test('footfalls / Zijing bridge contacts follow the two soles at their actual landing elevation',()=>{
  for(const [x,z,yaw,kind] of [[562,475.1,-Math.PI/2,'mount'],[557,476.9,Math.PI,'vault']] as const){
    track(({w,s,input,sounds,place})=>{
      place(x,z,yaw)
      input.move=1
      for(let i=0;i<300&&!s.p.climb;i++)w.step()
      const route=s.p.climb
      assert(route&&route.kind===kind)
      const first=sounds.length
      input.move=0
      for(let i=0;i<180&&s.p.climb;i++)w.step()
      assert(!s.p.climb&&s.p.grounded)
      assert(s.events.some(e=>e.name===kind+'.done'))
      const hits=footsteps(w)
      assert.deepEqual(hits.map(e=>e.tick),sounds)
      const feet=hits.slice(first)
      assert.deepEqual(feet.map(e=>e.data!.foot),['left','right'])
      for(const e of feet){
        const at=e.data!.at as Vec
        assert(Math.abs(at[1]-route.to.y)<.07)
        assert(Math.hypot(at[0]-route.to.x,at[2]-route.to.z)<.2)
      }
    })
  }
})
test('footfalls / stock world still owns the contact clock and its sound',()=>{
  const w=new World(def)
  try{
    w.run({type:'move',forward:1,right:0});w.advance(180)
    const hits=footsteps(w)
    assert(hits.length>=2)
    assert.equal(soundBatch(w,hits).length,hits.length)
  }finally{w.dispose()}
})
