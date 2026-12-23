// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {driveLane,driver,witness} from '../scripts/qa/cabin-lane'
import {designs} from '../scripts/qa/vehicle-designs'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {plane,wave} from '../src/kernel/math'
import {ready} from '../src/kernel/physics'
import {HZ} from '../src/kernel/protocol'
import {World} from '../src/kernel/world'
import {vehicleClearance} from '../src/systems/riding'

await ready()
const rigs=designs(compile(loadSources('campus'),'campus').entities)

function drive(w:World,forward:number,right:number,frames=HZ){
  const v=w.state.vehicles[driver]
  w.request({type:'move',forward,right},'player')
  let last=witness(w)
  for(let i=0;i<frames;i++){
    const events=w.step(),now=witness(w)
    assert.equal(w.actor.riding,driver)
    assert(!w.actor.transition)
    const collision=v.cartSeat?vehicleClearance(w.physics,w.defs.get(driver)!,
      now.p,v.yaw,v.pitch,v.steer,true,v.roll,[],true):now.collision
    assert(!collision,collision??'')
    assert(!events.some(e=>e.type==='actor.recovered'||e.type==='command.rejected'))
    // Check the whole manoeuvre, including the first frame out of contact.
    assert(plane(last.p,now.p)<.12)
    last=now
  }
  return last
}

for(const rig of rigs)for(const dir of [1,-1] as const){
  const end=dir===1?'front':'rear'
  test(rig.id+' / steer both ways at a '+end+' stop and drive clear without leaving',()=>release(rig,dir))
  if(rig.ride!.cart&&dir===1)test(rig.id+' / paddle away from a wall in the basket',()=>release(rig,dir,true))
}

function release(rig:typeof rigs[number],dir:1|-1,seated=false){
  assert(rig.body?.shape==='box')
  const s=rig.ride!,gap=s.cabin?1.5+rig.body.size[2]/2+Math.abs(s.offset[2]):2.3
  const lane=driveLane(rig,{dir,degrees:0,fixture:{
    id:'lane.wall',name:'wall',p:[0,1,-gap-.1],body:{mode:'fixed',shape:'box',size:[12,2,.2]}
  }})
  const w=seated?new World(lane.def):lane
  try{
    if(seated){
      // Reuse the lane but board the basket instead of pushing the cart.
      lane.dispose()
      w.advance(12)
      w.run({type:'sit',id:driver},'player')
      w.advance(w.actor.transition!.duration+3)
      assert(w.state.vehicles[driver].cartSeat)
    }
    const v=w.state.vehicles[driver],stop=drive(w,dir,0,(seated?3:2)*HZ)
    assert(stop.speed===0&&stop.p[2]<-1&&stop.p[2]>-gap)
    for(const side of [-1,1]){
      // Keep applying power. Some bars can only turn part way at this wall.
      const held=drive(w,dir,side)
      assert(-side*v.steer>.08,String(v.steer))
      assert(plane(held.p,stop.p)<.05&&held.p[2]>-gap)
    }
    const clear=drive(w,-dir,1,(seated?2:1)*HZ)
    assert(clear.speed*dir<-.5&&clear.p[2]-stop.p[2]>.4,JSON.stringify(clear))
    assert(dir*wave(clear.yaw-stop.yaw)>.04&&v.steer<-.1)
  }finally{w.dispose()}
}

// The rear wheel has room to roll, but swinging the fork into the side
// panel used to block every subsequent reverse tick until input went neutral.
for(const id of ['fleet.cycle','fleet.pearl'])test(id+' / back out beside a parallel wall on lock',()=>{
  const rig=rigs.find(e=>e.id===id)!
  assert(rig.body?.shape==='box')
  const w=driveLane(rig,{dir:1,degrees:0,obstacle:'shoulder',
    distance:.85,gap:rig.body.size[0]/2+.002,height:1.7})
  try{
    drive(w,1,0,Math.round(.85*HZ))
    drive(w,1,1)
    const start=drive(w,1,-1,HZ/2)
    // A mobile rig might already have accelerated away from the panel.
    // Leave enough time to brake before measuring actual backward travel.
    const back=drive(w,-1,1,2*HZ)
    assert(back.speed<-.3&&back.p[2]-start.p[2]>.25,JSON.stringify({start,back}))
  }finally{w.dispose()}
})
