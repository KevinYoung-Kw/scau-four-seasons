// SPDX-License-Identifier: MIT
// Build the fleet first with node next/tools/fleet/work.mjs. Tests use
// the campus skin and the same mount/pose API as the browser.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test,{after} from 'node:test'
import {Bone,Quaternion,Vector3} from 'three'
import {skinCases,testSkin} from './skin'
import {Game,blank,Person} from '../src/sim'
import {Motor} from '../src/drive'
import {delta,dist,type P} from '../src/ground'
import {seatHipY} from '../src/pose'
import {additions} from '../src/court'
import {fixture} from './fixture'
import {special,specialSupports} from '../src/fleet/special'
import {seated} from '../src/fleet/contact'
import {seconds} from '../src/fleet/rider'
import type {Mount} from '../src/fleet/schema'

const fleet=['f76Arrow','f76Arrow26','f76Furrow','f76Orchard','f76Post','hsCanopyTrike']
const read=(id:string):Mount=>JSON.parse(readFileSync('local/v15/rebind/fleet/'+id+'.json','utf8'))
const round=(n:number)=>Math.round(n*1e3)/1e3
const span=(a:P,b:P)=>Math.hypot(dist(a,b),a.y-b.y)
const g=await fixture(additions)
after(()=>g.world.free())

for(const file of skinCases('ning-low'))for(const id of fleet)test(file+' · '+id+' · reversible approach, actual wrist and ankle targets, and driving handoff',async()=>{
  const m=read(id),s=m.seats[0],c=new Motor(701,2.024,554,2.23,m)
  const a=new Person(0,0,0,.88)
  c.roll=-.041;c.pitch=.069
  const landing=c.at(...s.exit)
  landing.y+=.027
  const start=c.at(s.exit[0]+.53,0,s.exit[2]-.67)
  const angle=Math.atan2(c.x-start.x,c.z-start.z)
  const count=Math.ceil(60*seconds(m,0,start,landing))
  const {scene:rig,pose,joint:get}=await testSkin(file)
  const bones:Bone[]=[]
  rig.traverse(o=>{if(o instanceof Bone)bones.push(o)})
  assert(bones.length>50)
  const old=new Map<string,Quaternion>()
  let maxStep=0,maxAngle=0,angleBone='',ankle=0,wrist=0,neutral=0,atLock=0,tip=0
  let previous:P|undefined
  const path:number[][]=[]
  function sample(t:number,reverse=false){
    special(c,a,t,0,reverse?landing:start,landing,reverse?c.yaw:angle,reverse)
    const q=specialSupports(a,c,0,t,landing)
    pose({dt:1/60,time:t*count/60,travel:a.travel,speed:a.speed,turn:0,crouch:0,air:0,vy:0,
      vault:0,sit:a.sit,driving:true,bars:m.kind==='trike',steer:c.steer,kick:0,carry:0,wave:0,look:0,feet:[0,0],...q})
    for(const bone of bones){
      const last=old.get(bone.name)
      if(last){
        const deg=last.angleTo(bone.quaternion)*180/Math.PI
        if(deg>maxAngle){maxAngle=deg;angleBone=bone.name}
      }
      old.set(bone.name,bone.quaternion.clone())
    }
    if(previous)maxStep=Math.max(maxStep,span(previous,a))
    previous=a.point()
    for(let i=0;i<2;i++){
      const side=i?'right':'left'
      const df=get(side+'Foot').distanceTo(new Vector3(...q.mountFeet![i]))
      const dh=get(side+'Hand').distanceTo(new Vector3(...q.mountHands![i]))
      if(q.mountPlant===1)ankle=Math.max(ankle,df)
      if(q.mountHold===1)wrist=Math.max(wrist,dh)
      if(t===1){
        if(!c.steer)neutral=Math.max(neutral,df,dh)
        else atLock=Math.max(atLock,df,dh)
      }
    }
    tip=Math.max(tip,a.y+seatHipY-c.y)
    return [a.x,a.y,a.z,a.yaw,a.sit,...q.mountFeet!.flat(),...q.mountHands!.flat()]
  }
  for(let j=0;j<=count;j++){
    const state=sample(j/count)
    assert(state.every(Number.isFinite))
    if(!j)assert(span(a,start)<1e-6)
    path.push(state)
  }
  assert(span(a,c.at(s.hip[0],s.hip[1]-seatHipY,s.hip[2]))<1e-6)
  assert(a.sit===1&&Math.abs(delta(a.yaw-c.yaw))<1e-7)
  const joint=specialSupports(a,c,0,1,landing),control=seated(c,0)
  assert.deepEqual(joint.mountFeet,control.mountFeet)
  assert.deepEqual(joint.mountHands,control.mountHands)
  // A gradual steering sweep checks full-lock wrist reach in both directions.
  for(let i=0;i<=80;i++){c.steer=Math.sin(i*Math.PI/40)*.5;sample(1)}
  c.steer=0
  for(let j=count;j>=0;j--){
    const reversed=specialPath(j/count)
    assert.deepEqual(reversed,path[j])
  }
  function specialPath(t:number){
    special(c,a,t,0,start,landing,angle,false)
    const q=specialSupports(a,c,0,t,landing)
    return [a.x,a.y,a.z,a.yaw,a.sit,...q.mountFeet!.flat(),...q.mountHands!.flat()]
  }
  const exitFrames=Math.ceil(60*seconds(m,0,landing,landing))
  for(let j=exitFrames;j>=0;j--)sample(j/exitFrames,true)
  assert(span(a,landing)<1e-6&&a.sit<1e-6)
  console.info('mount',JSON.stringify({id,count,exitFrames,maxStepM:round(maxStep),angleBone,
    maxRotationDeg:round(maxAngle),ankleMm:round(ankle*1000),wristMm:round(wrist*1000),
    seatedMm:round(neutral*1000),steeringMm:round(atLock*1000),peakPelvisM:round(tip)}))
  assert(maxStep<.085&&maxAngle<40,'discontinuous transfer on '+id)
  assert(neutral<.002&&atLock<.014&&ankle<.012&&wrist<.023)
  if(m.kind==='race'||m.kind==='tractor')assert(tip>1.235)
})

test('Campus input can interrupt each special vehicle, resume and dismount with valid support',()=>{
  for(const id of fleet){
    const m=read(id),s=new Game(g,()=>{},m),p=s.p
    const press=(key:string)=>s.step({...blank(),actions:[key]})
    const rest=(frames:number)=>{for(let i=0;i<frames;i++)s.step(blank())}
    const start=p.point()
    press('use')
    assert.ok(s.trip,id)
    const duration=Math.ceil(seconds(m,0,s.trip.start,s.trip.end)*60)
    const interrupt=Math.floor(duration*.61)
    rest(interrupt)
    assert.ok(s.trip&&s.trip.progress>.44&&s.trip.progress<.86,id)
    press('cancel')
    rest(interrupt+18)
    assert.ok(!s.onBoard&&p.grounded&&span(start,p)<.1,id)
    press('use')
    rest(duration+24)
    assert.ok(s.ride&&p.sit===1&&span(s.seatPoint,p)<.001,id)
    press('use')
    rest(Math.ceil(seconds(m,0,start,start)*60)+24)
    assert.ok(!s.onBoard&&p.grounded&&g.safe(p),id)
    const events=s.events.filter(e=>!e.who).map(e=>e.name)
    assert.deepEqual(events.filter(n=>['car.enter','car.leave','transfer.cancel','support.recover'].includes(n)),
      ['transfer.cancel','car.enter','car.leave'],id)
  }
})
