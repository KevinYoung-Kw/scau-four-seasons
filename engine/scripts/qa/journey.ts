// SPDX-License-Identifier: MIT
import {cycleLock} from '../../src/systems/riding'
// Player-equivalent closed-loop course. No debug commands or world edits.
import {compile} from '../../src/content/compiler'
import {loadSources} from '../../src/content/load'
import {ready} from '../../src/kernel/physics'
import {World} from '../../src/kernel/world'
import type {Vec} from '../../src/content/schema'
import type {Cmd} from '../../src/kernel/protocol'
import {clamp,forward,look,wave,plane,vadd,dist} from '../../src/kernel/math'
import {strict as assert} from 'node:assert'
import {mkdirSync,writeFileSync} from 'node:fs'

await ready()
const def=compile(loadSources('campus'),'campus')
const w=new World(def),id=process.argv[2]??'fleet.blue'
const a=w.actor,s=w.state,v=s.vehicles[id],spec=w.defs.get(id)!.ride!
const parkOther=w.rides.find(e=>e.id!==id)!.id,other=w.position(parkOther)
const out=process.argv[3]??'local/runs'
mkdirSync(out,{recursive:true})
const samples:unknown[]=[],keyframes:unknown[]=[],events:unknown[]=[],times:number[]=[]
const t0=performance.now()
const mark=(name:string)=>{
  const {tick}=s,position=a.p
  console.log(name,tick,position.map(x=>+x.toFixed(3)),v.odometer.toFixed(2),v.yaw.toFixed(3))
  keyframes.push({name,tick,position,other:w.position(parkOther),vehicle:w.position(id),odometer:v.odometer,
    parked:a.riding===null,seated:a.seated?.slot??null})
}
function step(n=1){
  for(let i=0;i<n;i++){
    const begin=performance.now(),batch=w.step()
    times.push(performance.now()-begin)
    events.push(...batch)
    for(const e of batch){
      if(e.type==='command.rejected'||e.type==='transfer.cancelled'||e.type==='actor.recovered')throw Error(JSON.stringify(e))
      if(e.type==='actor.blocked'||e.type==='vehicle.impact')console.log(JSON.stringify(e),a.p,v.speed)
    }
    if(s.tick%9===0)samples.push([s.tick,...a.p,v.speed,v.pitch,v.roll,v.odometer,v.steer])
  }
}
const ask=(cmd:Cmd,n=1)=>{w.request(cmd,'agent');step(n)}
function finish(){
  assert(a.transition)
  step(a.transition.duration-a.transition.index+1)
  assert.equal(a.transition,null)
}
const pt=(x:number,z:number):Vec=>[x,0,z]
// Follow the measured cycle lanes through the planters on the west bank
// and the columns on the span. See scripts/inspection/zijing/routes.ts.
const cycleLane=(side:-1|1)=>[254,296,307,559].map(x=>{
  const approach=x<307
  const mid=approach?483.663+(x-282)*.008733:483.97322-(x-307)*.011971
  return pt(x,mid+side*(approach?5.2:4.55))
})
const way:Vec[]=[
  pt(103,476),pt(110,483.6),pt(117,486.3),pt(185,486.7),pt(240,486.7),
  // Stay outside both rows of planters. Turn through the opening between
  // x=592.20 and x=602.50, then rejoin the north cycle lane on the span.
  ...cycleLane(1),pt(567,486.09),pt(594.4,486.11),
  ...Array.from({length:12},(_,i)=>{
    const t=(i+1)/12*Math.PI
    return pt(594.4+5.025*Math.sin(t),481.085+5.025*Math.cos(t))
  }),pt(567,476.13),...cycleLane(-1).reverse(),pt(201,479.43),
  pt(163,478.9),pt(153.5,479.1),pt(149,480.9),pt(146.5,485),pt(146.5,498.75)
]
function pedal(){
  let j=0,stuck=0
  const path=[a.p,...way]
  let last=0
  for(let k=0;k<3500;k++){
    const p=vadd(a.p,forward(v.yaw),-spec.rearHub![2])
    const remaining=plane(a.p,path.at(-1)!)
    if(j>=path.length-2&&remaining<.20+v.speed**2/15.1){
      ask({type:'move',forward:0,right:0,brake:true},110)
      return
    }
    let r=clamp(1.52+v.speed*.42,1.6,5.3),best:Vec=p
    for(let i=j;i+1<path.length;i++){
      const at=path[i],to=path[i+1],x=to[0]-at[0],z=to[2]-at[2]
      const dot=(p[0]-at[0])*x+(p[2]-at[2])*z,u=clamp(dot/(x*x+z*z))
      if(i===j&&u>=.999&&i+2<path.length){j++;continue}
      const point=i===j?pt(at[0]+x*u,at[2]+z*u):at
      const d=plane(point,to)
      if(r<d||i+2===path.length){
        const q=Math.min(1,r/(d||1))
        best=pt(point[0]+(to[0]-point[0])*q,point[2]+(to[2]-point[2])*q);break
      }
      r-=d
    }
    const speed=v.speed
    const yawError=wave(look(p,best)-v.yaw)
    const curve=2*Math.sin(yawError)/Math.max(.5,plane(p,best))
    const max=cycleLock(spec,speed)
    const right=clamp(-Math.atan(spec.wheelbase*curve)/max,-1,1)
    const bend=p[0]>590||(j<4&&p[0]<118)||(j>12&&p[0]<165)
    const cruise=Math.min(spec.maxSpeed,bend?2.85:6.7,Math.sqrt(3.74/Math.max(.01,Math.abs(curve))))
    ask({type:'move',forward:cruise/spec.maxSpeed,right,brake:speed>cruise+.35},7)
    if(j!==last||k%112===0){last=j;mark('road '+j)}
    if(v.speed<.01)stuck++
    else stuck=0
    if(stuck>=4)throw Error('route blocked at '+j+' / '+a.p+' face '+v.yaw)
  }
  throw Error('course timeout')
}
function face(yaw:number,pitch:number,steps=35){
  const from=a.yaw,elevation=a.pitch,rotation=wave(yaw-from)
  for(let i=1;i<=steps;i++){
    const t=i/steps,u=t*t*(3-2*t)
    ask({type:'look',yaw:from+rotation*u,pitch:elevation+(pitch-elevation)*u})
  }
}
function walk(x:number,z:number){
  const dest=pt(x,z)
  for(let i=0;i<300;i++){
    const d=plane(dest,a.p)
    if(d<.13){
      ask({type:'move',right:0,forward:0},18);return
    }
    w.request({type:'look',yaw:look(a.p,dest),pitch:-.09},'agent')
    ask({type:'move',right:0,forward:clamp(d*.98,.19,1)},5)
  }
  throw Error('walk blocked '+a.p)
}
let passed=false
try{
  step(18);mark('西北广场')
  ask({type:'action',id:'outing.loop'})
  assert.equal(a.destination,'campus.east-bank')
  ask({type:'summon',id,keepRoute:true},12);mark('召车')
  ask({type:'ride',id});finish();mark('上车')
  assert.equal(a.destination,'campus.east-bank')
  pedal();mark('北门停稳')
  assert.equal(a.destination,'arena.point.north')
  assert(v.odometer>985&&Math.abs(v.speed)<.001&&plane(a.p,pt(146.5,498.75))<1)
  ask({type:'dismount'});finish();mark('让开车身')
  assert.equal(a.destination,'arena.point.lobby')
  const parked=w.position(id)
  walk(146.5,503);walk(146.5,514);walk(146.5,519.66);mark('步行入馆')
  walk(151.22,518.25)
  face(0,-.27,48);mark('找到门厅座椅')
  ask({type:'use'});finish();assert(a.seated)
  mark('坐下')
  assert.equal(s.challenge,null)
  assert.equal(s.flags['outing.rides'],1)
  const reward=w.events.since(0,{type:'custom.outing.finished'}).events.at(-1)!
  assert.deepEqual(w.events.trace(reward.id).path.map(e=>e.type),[
    'command.requested','transfer.started','seat.occupied','activity.waypoint','activity.completed','custom.outing.finished'
  ])
  for(const yaw of [2.08,3.14,4.06]){
    face(yaw,-.07,42);step(27)
    mark('环顾')
  }
  ask({type:'stand'});finish();mark('起身')
  ask({type:'mark',id});face(look(a.p,pt(146.5,519.65)),-.12,46)
  walk(146.5,519.65);walk(146.5,513.5);walk(146.5,501)
  walk(parked[0]-.86,parked[2]+1.17)
  assert(w.focus()?.id===id)
  assert(dist(w.position(id),parked)<.001)
  assert(dist(w.position(parkOther),other)<.001)
  mark('找回原车')
  ask({type:'ride',id});finish();mark('再次骑行')
  passed=true
}finally{
  times.sort((a,b)=>a-b)
  const stats={passed,vehicle:id,ms:performance.now()-t0,ticks:s.tick,odometer:v.odometer,
    p50:times[Math.floor(.5*times.length)],p95:times[Math.floor(.95*times.length)],peak:times.at(-1),stream:w.physics.stream?.stats}
  console.log('Stats',JSON.stringify(stats))
  writeFileSync(out+'/'+id+'.json',JSON.stringify({stats,keyframes,events,samples}))
  writeFileSync(out+'/'+id+'.recording.json',JSON.stringify(w.recording))
  w.dispose()
}
