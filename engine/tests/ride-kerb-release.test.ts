// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {driveLane,driver,witness} from '../scripts/qa/cabin-lane'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import type {Entity,Pack,Vec} from '../src/content/schema'
import {plane,vadd} from '../src/kernel/math'
import {ready} from '../src/kernel/physics'
import {HZ} from '../src/kernel/protocol'
import {World} from '../src/kernel/world'
import {advanceChassis} from '../src/systems/chassis'
import {toVehicle,vehicleBody,vehicleClearance} from '../src/systems/riding'

await ready()
// Physical dimensions from tools/gamekit/truck_ride.py. The parcel truck
// belongs to the survey preview, which isn't required to run engine tests.
const truck:Entity={
  id:'fleet.parcel42',name:'box truck',p:[0,1.703,0],
  body:{mode:'kinematic',shape:'box',size:[2.11,3.4,5.995]},
  ride:{offset:[0,1.7,0],wheelbase:3.365,wheelRadius:.372,maxSpeed:12.5,summon:true,parking:[],
    frontHub:[0,.372,-1.9635],rearHub:[0,.372,1.4015],seat:[-.465,1.164,-1.9075],
    foot:[-.33,.873,-2.4115],grip:[-.274,1.444,-2.3155],
    steeringAxis:[0,.8,.6],steeringPivot:[-.465,1.444,-2.3155],
    cabin:{track:1.676,steeringRatio:12.5,eye:[-.465,1.972,-1.9615],headlights:[],
      entry:[[-1.56,0,-2.0745],[1.56,0,-2.0745]],steps:[[1.022,.404,-2.5415],[.857,.644,-2.5115],[.731,.864,-2.3275]],
      tyres:[{width:.218,outset:0},{width:.218,outset:0},{width:.39,outset:0},{width:.39,outset:0}]}}
}
const fleet=compile(loadSources('campus'),'campus').entities
const shuttle=fleet.find(e=>e.id==='fleet.zijing')!
const box=(id:string,p:Vec,size:Vec,yaw=0):Entity=>({id,name:id,p,yaw,body:{mode:'fixed',shape:'box',size}})

function kerb(source:Entity,h:number,gap:number,slope:number,wall:number,corner:boolean,edge?:number){
  const car=structuredClone(source),s=car.ride!,entry=s.cabin!.entry.find(q=>q[0]<0)!
  delete car.view;delete car.tags;delete s.access;delete s.parkPitch
  car.id=driver;car.yaw=0;car.p=vehicleBody([0,.003,0],s,0,0)
  s.parking=[];s.noRide=[]
  assert(car.body?.shape==='box')
  const z=edge??-Math.max(5,car.body.size[2]*.65+1.5)
  // Rotate the pavement around its near edge. One front tyre
  // reaches the lip first. The rear axle stays on the lower road.
  const data:Pack={schema:1,id:'lane',map:'lane',title:'kerb',spawn:'lane.start',entities:[
    {id:'lane.start',name:'entry',p:[entry[0],.016,entry[2]],anchor:{target:[0,1.25,0]}},car,
    box('lane.floor',[0,-.25,0],[80,.5,80]),
    box('lane.kerb',[-4*Math.sin(slope),h/2,z-4*Math.cos(slope)],[12,h,8],slope),
    box('lane.wall',[corner?1.27:0,h+.34,z-gap-.1],[corner?1.6:14,.68,.2],wall)
  ]}
  return new World(compile([{data,file:'lane.json'}],'lane'))
}

function board(w:World){
  w.advance(12)
  w.run({type:'use'},'player')
  w.advance(w.actor.transition!.duration+2)
  return (forward:number,right:number,frames:number)=>{
    w.request({type:'move',forward,right},'player')
    let last=witness(w)
    for(let i=0;i<frames;i++){
      w.step()
      const now=witness(w)
      assert.equal(w.actor.riding,driver)
      assert(!w.actor.transition&&!now.collision&&plane(last.p,now.p)<.1)
      last=now
    }
    return last
  }
}

for(const dir of [-1,1])test('parcel truck / restart with tyre shoulders on a kerb, direction '+dir,()=>{
  // Both front hub rays still see the road, but the round tyres overlap the lip.
  const w=kerb(truck,.09,4,0,0,false,truck.ride!.frontHub![2]-.14)
  try{
    const e=w.defs.get(driver)!,v=w.state.vehicles[driver]
    let foot:Vec=[0,.003,0]
    for(let i=0;i<HZ;i++){
      const step=advanceChassis(w.physics,e,v,foot,{forward:dir,right:1,brake:false,sprint:false},1,true,()=>undefined)
      assert(!step.blocked,step.blocked?.id)
      assert(Math.hypot(...step.foot.map((x,j)=>x-foot[j]))<.1)
      foot=step.foot
    }
    assert(v.speed*dir>.5&&-foot[2]*dir>.4)
    assert(Math.abs(v.yaw)>.02)
  }finally{w.dispose()}
})

for(const rail of [false,true])test('post trike / settle after '+(rail?'banking into stair rail':'nose landing'),()=>{
  const w=driveLane(fleet.find(e=>e.id==='fleet.post')!,{degrees:0,dir:1,
    fixture:box('lane.rail',[.875,.9,-10],[.25,1.8,8])})
  try{
    const e=w.defs.get(driver)!,v=w.state.vehicles[driver]
    let foot:Vec=rail?[.136,.65,-10]:[0,1.08,-10]
    v.pitch=rail?-.23:-.96
    v.roll=rail?.02:0
    v.axles={air:3,front:-3,rear:-3,falling:rail?[-3,-3,-2,-3]:[-8,-8,-7,-7]}
    const clear=()=>assert(!vehicleClearance(w.physics,e,foot,v.yaw,v.pitch,v.steer,true,v.roll))
    clear()
    for(let i=0;i<2*HZ;i++){
      const step=advanceChassis(w.physics,e,v,foot,{forward:i<HZ?0:-1,right:0,brake:false,sprint:false},0,true,()=>undefined)
      assert(plane(step.foot,foot)<.06)
      foot=step.foot
      clear()
    }
    assert(Math.abs(foot[1])<.02&&Math.abs(v.pitch)<.02&&v.speed<-.4&&foot[2]>-9.5,JSON.stringify({foot,v}))
  }finally{w.dispose()}
})

test('oblique impact retains momentum along the wall and accepts immediate reverse',()=>{
  const yaw=.43
  const w=driveLane(shuttle,{degrees:0,dir:1,fixture:box('lane.wall',[0,1,-13],[32,2,.2],yaw)})
  try{
    for(let i=0;i<5*HZ;i++){
      const impact=w.step().find(e=>e.type==='vehicle.impact')
      if(!impact)continue
      const hit=witness(w)
      assert.equal(impact.target,'lane.wall')
      assert(!hit.collision&&hit.speed>0)
      const incoming=Number(impact.data?.speed)
      assert(hit.speed<=incoming*Math.sin(yaw)**2+.001)
      w.request({type:'move',forward:-1,right:1},'player')
      w.advance(HZ)
      const back=witness(w)
      assert.equal(w.actor.riding,driver)
      assert(!back.collision&&back.speed<-1&&back.p[2]>hit.p[2]+.5)
      return
    }
    assert.fail('the test vehicle must reach the angled wall')
  }finally{w.dispose()}
})

test('parcel truck / release steering and reverse after hitting a planter at an angle',()=>{
  const w=kerb(truck,.12,1.1,.45,.53,false)
  try{
    const drive=board(w)
    drive(1,0,114)
    const stop=drive(1,-1,112)
    assert(stop.speed===0&&stop.pitch>.005&&stop.roll<-.01)
    // Unloading the front corner changes roll more than the first few
    // tenths of a millimetre of backing travel can compensate for.
    const back=drive(-1,0,HZ)
    assert(back.speed<-.5&&back.p[2]-stop.p[2]>.4,JSON.stringify({stop,back}))
  }finally{w.dispose()}
})

// Keep the original campus coordinates for the Float32 chassis round trip.
// The front overhang rests on top of the planter, beyond the sidewalk.
function planter(post=false){
  const car=structuredClone(truck),s=car.ride!,yaw=1.52
  const foot:Vec=[-1002,6.313,-390.85]
  car.id=driver;car.yaw=yaw;car.p=vehicleBody(foot,s,yaw,0)
  const entry=vadd(foot,toVehicle(s.cabin!.entry[0],yaw,0))
  entry[1]=6.326
  const data:Pack={schema:1,id:'lane',map:'lane',title:'planter',spawn:'lane.start',entities:[
    {id:'lane.start',name:'entry',p:entry,anchor:{target:car.p}},car,
    box('lane.floor',[-1002,6.06,-391],[80,.5,80]),
    box('lane.paving',[-1007.865,6.51,-391],[1.97,.02,12]),
    box('lane.planter',[-1009.48,6.625,-391.46],[.59,.64,1.42])
  ]}
  if(post)data.entities.push(
    box('lane.post',[-1008.48,8.32,-392.71],[.12,3.6,.12]),
    box('lane.adjacent',[-1009.48,6.625,-389.28],[.59,.64,1.42]))
  return new World(compile([{data,file:'lane.json'}],'lane'))
}

test('parcel truck / start from rest and back off a planter next to a lamp post on lock',()=>{
  const w=planter(true)
  try{
    const drive=board(w)
    const stop=drive(1,0,265)
    assert(stop.pitch>.08&&Math.abs(stop.p[0]+1006.92)<.06)
    const back=drive(-1,-1,138)
    assert(back.p[0]-stop.p[0]>1&&back.speed<-.5&&back.yaw<stop.yaw,JSON.stringify(back))
  }finally{w.dispose()}
})

for(const side of [-1,0,1])test('parcel truck / back off the top of the planter, steering '+side,()=>{
  const w=planter()
  try{
    const drive=board(w)
    w.state.vehicles[driver].speed=5
    const stop=drive(1,0,83)
    assert(stop.speed===0&&Math.abs(stop.p[0]+1006.916)<.03&&stop.pitch>.08)
    const back=drive(-1,side,HZ)
    assert(back.speed<-1&&back.p[0]-stop.p[0]>.75&&back.pitch<stop.pitch,JSON.stringify(back))
    if(side)assert((back.yaw-stop.yaw)*side>.05)
  }finally{w.dispose()}
})

for(const rig of [truck,shuttle])for(const [height,gap,slope,wall,corner,side] of [
  [.16,1,.12,.15,false,1], [.16,1,.45,.53,false,1],
  [.12,1.17,.18,.12,true,-1], [.09,1.23,.18,-.12,true,0]
] as const)test(rig.id+' / reverse at a raised planter '+height+' m, yaw '+wall,()=>{
  const w=kerb(rig,height,gap,slope,wall,corner)
  try{
    const drive=board(w)
    const stop=drive(1,0,208)
    assert(stop.speed===0&&stop.pitch>.005&&stop.p[2]<-2.5,JSON.stringify(stop))
    const held=drive(0,side,46)
    assert(plane(held.p,stop.p)<.01)
    if(side)assert(w.state.vehicles[driver].steer*side<-.4)
    const back=drive(-1,side,HZ)
    assert(back.speed<-.5&&back.p[2]-held.p[2]>.4,JSON.stringify({held,back}))
    if(side)assert(back.yaw*side>.025)
  }finally{w.dispose()}
})
