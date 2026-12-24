// SPDX-License-Identifier: MIT
import test from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import type {Vec} from '../src/content/schema'
import {DT,rest} from '../src/kernel/protocol'
import {World} from '../src/kernel/world'
import {type Physics,ready} from '../src/kernel/physics'
import {delta,dist,look,plane,vadd} from '../src/kernel/math'
import {cabinDoor,cabinEntries,cabinWheels,pilot,pilotLocal,rimGrip,rollCorners,steeringTurn} from '../src/systems/cabin'
import {controls,forkPoint,toVehicle,vehicleFoot} from '../src/systems/riding'
import {roadFit} from '../src/systems/suspension'
import {createAvatar} from '../src/view/avatar'
import {designs} from '../scripts/qa/vehicle-designs'

await ready()
const def=compile(loadSources('campus'),'campus')
const vehicles=designs(def.entities).filter(e=>!!e.ride?.cabin)
assert.ok(vehicles.length)
const save=(w:World)=>JSON.parse(JSON.stringify(w.save()))
for(const e of vehicles){
  const id=e.id,s=e.ride!,cab=s.cabin!,g=s.wheelbase
  if(!cab.trike)test(id+' / inside and outside wheel share one turning centre, reversed travel cancels all four arcs',()=>{
    for(const sign of [-1,1]){
      const v={...restVehicle(),steer:sign*.46}
      const wheels=cabinWheels(s,v)
      const R=g/Math.tan(v.steer)
      assert(Math.abs(g/Math.tan(wheels.FL.steer)+cab.track/2-R)<1e-8)
      assert(Math.abs(g/Math.tan(wheels.FR.steer)-cab.track/2-R)<1e-8)
      for(let i=0;i<370;i++)rollCorners(s,v,.13,.13/R)
      const d=cabinWheels(s,v)
      assert(sign*(d.RR.travel-d.RL.travel)>0)
      assert(d.FL.travel>d.RL.travel&&d.FR.travel>d.RR.travel)
      for(let i=0;i<370;i++)rollCorners(s,v,-.13,-.13/R)
      assert(Object.values(cabinWheels(s,v)).every(w=>Math.abs(w.travel)<1e-8))
      for(let i=0;i<210;i++){
        Object.assign(v,controls(v,s,{...rest(),right:sign}))
        assert.equal(v.speed,0)
      }
      if(cab.steeringLimit!==undefined)assert(Math.abs(v.steer*sign+cab.steeringLimit)<1e-5)
      else assert(v.steer*sign<-.5)
    }
  })
  if(!cab.trike)test(id+' / the axle frame fits a compound bank, and an isolated rise compresses opposing springs',()=>{
    const v=restVehicle(),zero:Vec=[0,0,0]
    const sample=(road:(x:number,z:number)=>number)=>{
      const mock={support:([x,,z]:Vec)=>({y:road(x,z)})} as Physics
      const fit=roadFit(mock,s,zero,zero,0,v,0,0,DT,0,true)
      assert(typeof fit!=='string')
      for(let i=0;i<4;i++){
        const track=i<2?cab.track:cab.rearTrack??cab.track
        const x=(i%2?1:-1)*track/2,z=i<2?s.frontHub![2]:s.rearHub![2]
        const r=i<2?s.frontRadius??s.wheelRadius:s.wheelRadius
        const y=fit.p[1]+toVehicle([x,fit.springs[i]+r,z],0,fit.pitch,fit.roll)[1]
        assert(Math.abs(y-r-road(x,z)-.003)<1e-6)
      }
      return fit
    }
    const bank=sample((x,z)=>.04*x-.035*z)
    assert(bank.pitch>.03&&bank.roll>.039)
    assert(bank.springs.every(x=>Math.abs(x)<1e-8))
    const curb=sample((x,z)=>x>0&&z<0?.126:0)
    assert(curb.springs[1]>.03&&curb.springs[2]>.03&&curb.springs[3]<-.03)
  })
  test(id+' / both hands remain on the rotating controls with feet on the floor',()=>{
    const a=createAvatar(Uint8Array.from(gunzipSync(readFileSync('public/models/player.bin.gz'))).buffer)
    const v=restVehicle(),base=pilotLocal(s)
    const point=(q:Vec,side:number):Vec=>[side*(q[0]-base[0]),q[1],q[2]-base[2]]
    try{
      for(let i=-70;i<=70;i++){
        v.steer=i*.007
        const contact=[-1,1].map(side=>{
          const q=rimGrip(steeringTurn(s,v),side,!!cab.yoke||!!cab.trike)
          const target=delta(forkPoint(s,vadd(point(s.grip,side),base),q.turn),base)
          return {p:vadd(target,s.steeringAxis,q.lift),lift:q.lift}
        })
        assert(contact.every(x=>x.lift===0))
        const seat:Vec=[0,s.seat[1],0],leftRest=point(s.foot,-1),rightRest=point(s.foot,1)
        a.update({action:'ride',dt:DT,time:(70+i)*DT,speed:3,strafe:0,charge:0,release:0,still:0,side:1,
          grounded:true,vertical:0,steer:v.steer,pitch:0,carry:null,held:null,
          ride:{seat,cabin:{steps:cab.steps,trike:!!cab.trike},leftRest,rightRest,leftGrip:contact[0].p,rightGrip:contact[1].p}})
        assert(!a.rig.helmet.visible)
        for(const [j,hand] of [a.rig.handL,a.rig.handR].entries()){
          const palm=new T.Vector3(0,-.071,0).applyQuaternion(hand.quaternion).add(hand.position)
          palm.y-=.039
          assert(palm.distanceTo(new T.Vector3(...contact[j].p))<.014,JSON.stringify({j,i,p:palm.toArray(),goal:contact[j].p}))
        }
        for(const [j,foot] of [a.rig.footL,a.rig.footR].entries()){
          const f=foot.position
          assert(dist([f.x,f.y-.108,f.z-.076],j?rightRest:leftRest)<.006)
        }
      }
    }finally{a.dispose()}
  })
  test(id+' / enter from each door, load on a step and while moving, roll out without wearing a helmet',()=>{
    const w=new World(def,true)
    try{
      const get=()=>w.state.vehicles[id]
      for(const side of [-1,1]){
        const v=get(),foot=vehicleFoot(w.position(id),s,v.yaw,v.pitch,v.roll)
        const via=cabinEntries(foot,s,v)[side===-1?0:1]
        w.run({type:'debug.pose',p:via,yaw:look(via,foot)},'debug');w.advance(18)
        assert.equal(w.focus()?.id,id)
        w.run({type:'use'})
        const t=w.actor.transition!
        assert(t.cabin&&t.side===side)
        w.advance(62);assert(cabinDoor(t)>.98)
        const q=save(w)
        w.load(q)
        assert.equal(w.actor.transition?.host,id)
        const bad=structuredClone(q)
        delete bad.state.actor.transition.cabin
        assert.throws(()=>w.load(bad),/invalid-transfer/)
        w.advance(t.duration+2)
        assert.equal(w.actor.riding,id)
        const now=get()
        assert(dist(w.actor.p,pilot(foot,s,now))<.06)
        assert(!w.actor.helmet)
        if(side<0){
          w.run({type:'use'});w.advance(200)
          assert(!w.actor.riding)
          assert(plane(w.actor.p,via)<.16)
        }
      }
      const here:Vec=[...w.actor.p]
      // Drive out of the bay in its surveyed open direction. Forward
      // into the wall behind a nose-in car is a stop, not a glide.
      const group=e.tags?.includes('street')?'street':e.tags?.includes('coach')?'coach':undefined
      const bays=JSON.parse(readFileSync('content/vehicles/'+(group?group+'-parked':'parking')+'.json','utf8'))
      const exit=e.ride!.access?.exit??(group?bays.units.find((u:{id:string})=>u.id===id)?.exit:
        bays.cars.find((u:{asset:string})=>u.asset===e.view?.asset)?.exit)
      assert.ok(Math.abs(exit)===1)
      // The parcel ramp faces a retaining rail 10.6 m away. Follow the
      // right turn out of the loading bay before the moving dismount.
      // The delivery trike faces the row opposite. Take the open lane
      // beside the truck so the coasting test does not end in a parked bike.
      const right=e.view?.asset==='hsparcel42'?1:e.view?.asset==='hsCanopyTrike'?.5:0
      w.run({type:'move',forward:exit,right});w.advance(156)
      assert(plane(w.actor.p,here)>1.25&&get().speed*exit>2)
      const start=save(w)
      assert(start.state.vehicles[id].corners)
      w.advance(12)
      const end:Vec=[...w.actor.p]
      w.load(start);w.advance(12)
      assert(dist(w.actor.p,end)<.012)
      const invalid=save(w)
      invalid.state.vehicles[id].corners[0]=10000
      assert.throws(()=>w.load(invalid),/invalid-vehicle/)
      w.run({type:'use'});w.advance(23)
      assert(w.actor.transition?.rolling)
      w.load(save(w));w.advance(151)
      assert(!w.actor.riding&&!w.actor.helmet&&!w.actor.transition)
      assert(get().speed*exit>.3&&get().coast)
    }finally{w.dispose()}
  })
}
function restVehicle(){return {speed:0,roll:0,pitch:0,yaw:0,steer:0,steerRate:0,
  wheelTravel:0,frontTravel:0,odometer:0,lastBell:0,support:0,side:1}}
