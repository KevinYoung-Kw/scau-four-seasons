// SPDX-License-Identifier: MIT
// One wheel integration path covers throttle, transfer and unattended travel.
// It owns the pose and odometry of the machine, never the player or camera.
import type {Entity,Vec} from '../content/schema'
import {nearHump} from '../content/speedHumps'
import type {Physics} from '../kernel/physics'
import {DT,type Motion,type Vehicle} from '../kernel/protocol'
import {approach,dot,forward,rot,vadd,xyz} from '../kernel/math'
import {advanceAxles,controls,fitWheels,vehicleBody,vehicleClearance,vehicleQ} from './riding'
import {rollCorners} from './cabin'
import {roadFit} from './suspension'
import {cargo} from './cargo'
import {scoot} from './cart'
import {basketLoad} from './basket'
import {bikeWitness,graze,turnForkAtStop,type Scrape,type Witness} from './glancing'
import {cabinGraze,cabinRelease,cabinWitness,onSkid,settleAlongRail} from './cabinContact'
import {perch,rollAxles} from './axles'
import {rollOff,skid} from './skid'
import {humpContact,humpRebound,humpSpeed,roadPitch} from './humpWork'

/** A parking ray can miss the lip of a curb under a round tyre. Check
 * equilibrium with the same contact solver that receives the throttle.
 * This also avoids spawning on a floor that only one wheel can reach. */
export function parkingPose(p:Physics,e:Entity,foot:Vec,yaw:number){
  if(e.ride!.cabin||e.ride!.cart){
    let fit=roadFit(p,e.ride!,foot,foot,yaw,{yaw,pitch:0,roll:0},0,0,DT,0,true)
    // On uneven ground the tilted caster centres no longer project to
    // the four points sampled by the level parking proposal. Re-evaluate
    // at their true positions. Keep the flat-ground path to one pass.
    if(e.ride!.cart&&typeof fit!=='string'&&Math.abs(fit.pitch)+Math.abs(fit.roll)>.03){
      for(let n=0;n<2;n++){
        const {pitch,roll}=fit
        fit=roadFit(p,e.ride!,fit.p,fit.p,yaw,{yaw,pitch,roll,springs:fit.springs},0,0,DT,0,true)
        if(typeof fit==='string')return
        if(Math.abs(fit.pitch-pitch)+Math.abs(fit.roll-roll)<.0004)break
      }
    }
    return typeof fit==='string'?undefined:fit
  }
  const base=fitWheels(p,e,foot,yaw,0,true)
  if(!base||Math.abs(base.pitch)>.18||Math.abs(base.p[1]-foot[1])>.22)return
  const pose={p:base.p,yaw,pitch:base.pitch,steer:0,roll:0}
  const fit=rollAxles(p,e.ride!,pose,base.p,yaw,0,0,undefined,0,DT)
  if(typeof fit==='string'||fit.axles?.air)return
  return {...fit,roll:0,springs:undefined}
}

type Boundary=(q:Vec,yaw:number,roll:number)=>string|undefined
type Passenger=(q:Vec,yaw:number,pitch:number,roll:number)=>string|null
type Trailer={ids:string[];push:(id:string)=>boolean;reserve:Passenger}
export type Stop={id:string;kind:'boundary'|'dismount'|'contact'|'support';speed:number;contact?:Witness}

// Project away just the inward component, then resolve the tangent back
// onto the drive axis. At a second obstruction the accepted wheel travel
// limits momentum, so holding the throttle cannot wind up speed in place.
function contactSpeed(speed:number,yaw:number,mileage:number,contact?:Witness){
  const inward=contact?Math.min(0,Math.sign(speed)*dot(forward(yaw),contact.normal)):0
  const along=Math.max(0,1-inward*inward)
  const remaining=Math.min(Math.abs(speed)*along,mileage/DT)
  // Sub-millimetre/second corrections from a pinned load are contact
  // jitter. Do not keep the motor creeping against a stopped crate.
  return remaining<.001?0:Math.sign(speed)*remaining
}

export function advanceChassis(p:Physics,e:Entity,v:Vehicle,from:Vec,m:Motion,wet:number,
                               occupied:boolean,boundary:Boundary,passenger?:Passenger,trailer?:Trailer){
  const result=integrate(p,e,v,from,m,wet,occupied,boundary,passenger,false,trailer)
  const o=p.object(e.id)
  p.watchChassis(e.id)
  o.setNextKinematicRotation(rot(vehicleQ(v.yaw,v.pitch,v.roll)))
  o.setNextKinematicTranslation(xyz(vehicleBody(result.foot,e.ride!,v.yaw,v.pitch,v.roll)))
  return result
}

/** Predict only the chassis. No impulses, event changes, next poses,
 * passenger reactions or forced braking are committed by a prediction. */
export function departingChassis(p:Physics,e:Entity,copy:Vehicle,from:Vec,m:Motion,wet:number,boundary:Boundary){
  return integrate(p,e,copy,from,m,wet,true,boundary,undefined,true).foot
}

function integrate(p:Physics,e:Entity,v:Vehicle,from:Vec,m:Motion,wet:number,
                   occupied:boolean,boundary:Boundary,passenger:Passenger|undefined,forecast:boolean,trailer?:Trailer){
  const spec=e.ride!
  const payload=spec.basket&&(spec.cart||spec.cabin)&&p.baskets.frame(e.id)?
    basketLoad(p,e,v).reduce((kg,id)=>kg+p.object(id).mass(),0):0
  const depth=p.waterAt(from)?.depth??0
  const supported=occupied&&!passenger&&spec.cabin&&v.axles?.air===3&&
    (Math.abs(v.speed)<1.8||m.brake||m.forward*v.speed<0)&&onSkid(p,e,v,from)
  // The override applies to the driver's controls only. Keep the real
  // suspension and all four fall velocities for the contact solve.
  // Broad phase only. Each tread chooses its own candidate on each substep.
  const hump=p.speedHumps?.length?nearHump(p.speedHumps,from[0],from[2],
    spec.wheelbase+Math.max(spec.wheelRadius,spec.frontRadius??0)+Math.abs(v.speed)*DT+.1):undefined
  let contact=hump&&humpContact(p.speedHumps,spec,from,v)
  const grip=supported?{...v,axles:undefined}:v
  const drive=contact?{...grip,pitch:roadPitch(spec,v.pitch,contact)}:grip
  const next=v.cartSeat?scoot(p,e,drive,from,m,wet,depth):controls(drive,spec,m,wet,depth,occupied,payload/(e.body?.mass??14))
  v.speed=next.speed
  const direction=Math.sign(next.speed)
  // A seated ball stays a load at rest as well as at speed. Other
  // stationary loose bodies still block an attempted pivot in place.
  const loose=direction?p.pushables():spec.basket?basketLoad(p,e,v):[]
  const incoming=next.speed,load=forecast?undefined:cargo(p,e,loose,v.yaw,v.pitch,incoming,occupied)
  let deferred=incoming
  if(load){
    next.change*=load.speed/incoming
    v.speed=next.speed=load.speed
  }
  // A supported pedestrian is above the chassis (or inside the bed).
  // Side and bumper encounters still have the ordinary solid contact.
  // The attached bins' old poses occupy the reversing path. Only replace
  // that test when the trailer can check every proposed pose atomically.
  const backing=direction<0&&trailer&&!passenger?trailer:undefined
  if(backing?.ids.length)passenger=backing.reserve
  const exempt=backing?[...loose,...backing.ids]:!occupied&&spec.cabin&&p.platform(p.foot(),1.6)===e.id?[...loose,'player']:loose
  const steps=Math.max(1,Math.ceil((Math.abs(next.speed)*DT+Math.abs(next.change)*(spec.cabin?spec.wheelbase*1.55:1.45))/.056))
  let scrape:Scrape|undefined
  let foot=from,yaw=v.yaw,pitch=v.pitch,mileage=0,blocked:Stop|undefined
  const oldSteer=v.steer,oldRoll=v.roll
  for(let i=0;i<steps;i++){
    const alpha=(i+1)/steps
    let steer=oldSteer+(next.steer-oldSteer)*alpha
    let roll=oldRoll+(next.roll-oldRoll)*alpha
    let distance=next.speed*DT/steps,change=next.change/steps
    let {p:guess,yaw:angle}=advanceAxles(spec,foot,yaw,v.axles?.air===3?0:pitch,distance,change)
    let road=spec.cabin||spec.cart?roadFit(p,spec,foot,guess,angle,{...v,yaw,pitch},steer,next.speed,DT/steps,
      spec.cart?0:-next.lateral*.0057):undefined
    // On landing, one falling tyre can reach a kerb's vertical face
    // before its partner loads. Resolve the shorter fall first so a
    // stationary chassis does not remain suspended without traction.
    if(spec.cabin&&typeof road==='string'&&road!=='road.edge'&&!next.speed&&v.axles?.air===3){
      road=roadFit(p,spec,foot,guess,angle,{...v,yaw,pitch},steer,0,DT/(2*steps),0)
    }
    if(road&&typeof road!=='string')roll=road.roll
    const powered=m.forward*next.speed>0&&!m.brake
    const wheels=(q:Vec,a:number)=>rollAxles(p,spec,{p:foot,yaw,pitch,steer:v.steer,roll:v.roll},
      q,a,steer,roll,v.axles,next.speed,DT/steps,powered)
    let result=road??wheels(guess,angle)
    // A round tyre first landing on a narrow rim can meet nearly the
    // whole arc in one tick. Spend part of the incoming motion climbing
    // the rim, only if a shorter advance really loads a tyre. Keep the
    // same lift limits, boundary, occupied hull and passenger tests.
    if(!road&&typeof result==='string'&&result!=='road.edge'&&powered&&v.axles?.air===3){
      for(const fraction of [.8,.6,.4,.2]){
        const partial=advanceAxles(spec,foot,yaw,0,distance*fraction,change*fraction)
        const landed=wheels(partial.p,partial.yaw)
        if(typeof landed==='string'||landed.axles?.air===3||landed.p[1]<=foot[1])continue
        result=landed;guess=partial.p;angle=partial.yaw
        distance*=fraction;change*=fraction
        next.change*=fraction;v.speed=next.speed*=fraction
        break
      }
    }
    let fit=typeof result==='string'?undefined:result
    const zone=p.outside(guess)||p.outside(vadd(guess,forward(angle),.65*direction))||boundary(guess,angle,roll)
    const clear=(pos:Vec,tilt:number,bank=roll)=>vehicleClearance(p,e,pos,angle,tilt,steer,occupied,bank,exempt,!!v.cartSeat)
    let hit=zone||(typeof result==='string'?result:clear(result.p,result.pitch))
    // A reverse contact can push an unhitched wheelie bin. Keep looking
    // for the wall or second bin that the first broad-phase hit concealed.
    while(hit&&backing&&fit&&!zone&&backing.push(hit)){
      passenger=backing.reserve
      exempt.push(hit)
      hit=clear(fit.p,fit.pitch)
    }
    if(spec.cabin&&hit&&!zone&&!passenger&&Math.abs(next.speed)<.6&&fit&&
      fit.p[1]<foot[1]&&!p.mutable.includes(hit)){
      const landed=settleAlongRail(p,e,hit,v,foot,{p:fit.p,yaw:angle,pitch:fit.pitch,roll,steer},DT/steps,clear)
      if(landed&&!boundary(landed.fit.p,angle,landed.fit.roll)){
        road=fit=landed.fit;roll=landed.fit.roll;hit=landed.hit
      }
    }
    if(spec.cabin&&hit&&!zone&&road&&typeof road!=='string'&&!p.mutable.includes(hit)){
      const slide=skid(p,e,hit,foot,{...v,yaw,pitch},road,angle,steer,next.speed,DT/steps,clear)
      if(slide&&!boundary(road.p,angle,road.roll)){
        roll=road.roll
        if(!forecast)scrape??=slide.scrape
        const ratio=next.speed?slide.speed/next.speed:1
        next.change*=ratio;next.lateral*=ratio*ratio
        v.speed=next.speed=slide.speed
        hit=null
      }
    }
    if(!road&&!zone&&hit&&fit&&!p.mutable.includes(hit)&&perch(spec,fit,steer,roll,v.speed,DT/steps,clear))hit=null
    // When parked against a post, straightening the frame can swing a
    // turned handlebar into it. Keep the existing lean while unwinding
    // the fork. Retest both wheels and the entire occupied volume.
    if(!road&&!zone&&hit&&fit&&occupied&&!passenger&&!forecast&&v.support>0&&!v.axles?.air&&
      Math.abs(roll)<Math.abs(v.roll)&&Math.abs(steer)<=Math.abs(v.steer)&&!boundary(guess,angle,v.roll)){
      const held=rollAxles(p,spec,{p:foot,yaw,pitch,steer:v.steer,roll:v.roll},
        guess,angle,steer,v.roll,v.axles,next.speed,DT/steps,m.forward*next.speed>0&&!m.brake)
      if(typeof held!=='string'&&!vehicleClearance(p,e,held.p,angle,held.pitch,steer,true,v.roll,loose)){
        fit=held;roll=v.roll;hit=null
      }
    }
    if(!hit&&fit)hit=passenger?.(fit.p,angle,fit.pitch,roll)??null
    if(!road&&hit&&fit&&!zone&&!passenger&&!forecast){
      const slip=graze(p,e,hit,{p:foot,yaw,pitch,steer:v.steer,roll:v.roll},
        {p:fit.p,yaw:angle,pitch:fit.pitch,steer,roll},v,DT/steps,occupied,loose,boundary)
      if(slip){
        scrape??=slip.scrape
        v.speed=next.speed=slip.velocity
        v.frontTravel+=slip.travel*direction*next.frontRatio;mileage+=slip.travel
        foot=slip.p;pitch=slip.pitch;yaw=slip.yaw
        if(slip.axles)v.axles=slip.axles;else delete v.axles
        v.steer=steer;v.steerRate=next.steerRate;v.roll=roll
        continue
      }
    }
    const impact=spec.cabin&&road&&hit&&hit!=='road.edge'&&!zone&&!passenger&&next.speed?
      {p:fit?.p??guess,yaw:angle,pitch:fit?.pitch??pitch,roll:fit?roll:v.roll,steer,tyre:!fit}:undefined
    if(impact&&hit&&occupied&&powered&&(v.axles?.air!==3||supported)&&Math.abs(next.speed)<1.8&&!p.mutable.includes(hit)){
      const release=cabinRelease(p,e,hit,v,{p:foot,yaw,pitch,roll:v.roll,steer:v.steer},impact,
        DT/steps,change,-next.lateral*.0057,loose,boundary)
      if(release){
        road=fit=release.fit;roll=road.roll
        angle=release.yaw;change=release.angle;distance=release.distance;hit=null
      }else if(change||steer){
        const retry=rollOff(p,e,{...v,yaw,pitch},foot,steer,DT/steps,exempt,boundary)
        if(retry){
          if(retry.slide){
            if(!forecast)scrape??=retry.slide.scrape
            v.speed=next.speed=retry.slide.speed
          }
          if(retry.rack!==steer)next.steerRate=0
          road=fit=retry.fit;roll=road.roll;angle=yaw;change=0;steer=retry.rack;hit=null
        }
      }
    }
    // A blocked turn can still leave room to roll back. Retry a shorter
    // arc and straight rolling, keeping the same travel budget. A bicycle
    // can also hold its last safe fork/lean until the bar clears the post.
    if(!spec.cabin&&hit&&occupied&&!passenger&&powered&&Math.abs(next.speed)<1.8&&
      !v.axles?.air&&(change||steer!==v.steer||roll!==v.roll)){
      for(const [scale,hold] of [[.5,false],[0,false],[0,true]] as const){
        if(hold&&(spec.cart||steer===v.steer&&roll===v.roll))continue
        const turn=change*scale,rack=hold?v.steer:steer
        const arc=advanceAxles(spec,foot,yaw,pitch,distance,turn)
        if(p.outside(arc.p)||p.outside(vadd(arc.p,forward(arc.yaw),.65*direction)))continue
        const base={p:foot,yaw,pitch,steer:v.steer,roll:v.roll}
        const lean=hold?v.roll:roll
        const cart=spec.cart?roadFit(p,spec,foot,arc.p,arc.yaw,{...v,yaw,pitch},rack,next.speed,DT/steps,0):undefined
        if(typeof cart==='string')continue
        const candidate=cart??rollAxles(p,spec,base,arc.p,arc.yaw,rack,lean,v.axles,next.speed,DT/steps,true)
        if(typeof candidate==='string')continue
        const tilt=cart?.roll??lean
        if(boundary(candidate.p,arc.yaw,tilt)||
          vehicleClearance(p,e,candidate.p,arc.yaw,candidate.pitch,rack,true,tilt,loose,!!v.cartSeat))continue
        if(cart)road=cart
        fit=candidate;roll=tilt;angle=arc.yaw;change=turn;steer=rack;hit=null
        if(hold)next.steerRate=0
        break
      }
    }
    if(hit||!fit){
      // Both the velocity projection and impact events need the actual
      // contact normal. Keep the ordinary free-rolling path query-free.
      let witness:Witness|undefined
      const observe=!zone&&!!v.speed
      if(observe&&hit&&!road&&fit)witness=bikeWitness(p,e,hit,{p:fit.p,yaw:angle,pitch:fit.pitch,steer,roll},occupied)
      if(observe&&hit&&spec.cart&&fit&&e.body?.shape==='box'){
        const center=vehicleBody(fit.p,spec,angle,fit.pitch,roll)
        witness=p.staticContact(hit,center,e.body.size,vehicleQ(angle,fit.pitch,roll))
      }
      // A broad bumper may overlap two posts in one 56 mm substep.
      // Find the first obstruction along the swept arc rather than
      // letting collider registration order decide. Re-fit all wheels
      // and book only the distance actually travelled. Only a contact
      // at speed needs refinement, never a stationary or unsupported rig.
      if(impact&&hit){
        const duration=DT/steps
        let contact=impact
        const trial=(alpha:number)=>{
          const change=next.change*alpha/steps,d=next.speed*DT*alpha/steps
          const a=advanceAxles(spec,foot,yaw,v.axles?.air===3?0:pitch,d,change)
          const turn=v.steer+(steer-v.steer)*alpha
          const f=roadFit(p,spec,foot,a.p,a.yaw,{...v,yaw,pitch},turn,next.speed,
            DT*alpha/steps,-next.lateral*.0057)
          if(typeof f==='string'){
            contact={p:a.p,yaw:a.yaw,pitch,roll:v.roll,steer:turn,tyre:true}
            return f
          }
          const block=vehicleClearance(p,e,f.p,a.yaw,f.pitch,turn,occupied,f.roll,loose)
          if(block)contact={p:f.p,yaw:a.yaw,pitch:f.pitch,roll:f.roll,steer:turn,tyre:false}
          return block||{...f,yaw:a.yaw,turn,d,change}
        }
        let lo=0,hi=1
        if(Math.abs(next.speed)*duration>.003)for(let j=0;j<6;j++){
          const mid=(lo+hi)/2,t=trial(mid)
          if(typeof t==='string'){hi=mid;hit=t}
          else lo=mid
        }
        // Retain a small separation to survive the Float32 pose round trip.
        const safe=lo-.0012*steps/(Math.abs(next.speed)*DT)
        const near=safe>0?trial(safe):undefined
        if(near&&typeof near!=='string'){
          foot=near.p;yaw=near.yaw;pitch=near.pitch;v.roll=near.roll;v.steer=near.turn
          v.springs=near.springs
          if(near.axles)v.axles=near.axles;else delete v.axles
          if(!forecast)rollCorners(spec,v,near.d,near.change)
          mileage+=Math.abs(near.d);v.frontTravel+=near.d/Math.cos(near.turn)
        }
        const remaining=near&&typeof near!=='string'?1-safe:1
        const slip=!forecast&&cabinGraze(p,e,hit,v,{p:foot,yaw,pitch,roll:v.roll,steer:v.steer},contact,
          {p:guess,yaw:angle,pitch:fit?.pitch??pitch,roll:fit?roll:v.roll,steer},
          duration*remaining,next.change*remaining/steps,-next.lateral*.0057,occupied,loose,boundary)
        if(slip){
          scrape??=slip.scrape
          const ratio=slip.velocity/next.speed
          next.change*=ratio;next.lateral*=ratio*ratio
          v.speed=next.speed=slip.velocity
          rollCorners(spec,v,slip.travel*direction,slip.angle)
          v.frontTravel+=slip.travel*direction/Math.cos(steer);mileage+=slip.travel
          foot=slip.p;pitch=slip.pitch;yaw=slip.yaw
          v.roll=slip.roll;v.springs=slip.springs;v.steer=steer;v.steerRate=next.steerRate
          if(slip.axles)v.axles=slip.axles;else delete v.axles
          continue
        }
        if(observe)witness=cabinWitness(p,e,hit,v,contact)
      }
      blocked={id:hit||'road.edge',kind:zone?zone.startsWith('edge.')?'boundary':'dismount':hit==='road.edge'?'support':'contact',speed:v.speed,...witness&&{contact:witness}}
      // Keep the signed travel parallel to a contact. A fork can
      // move its hub and bars, so solve its stationary contact separately.
      v.speed=contactSpeed(v.speed,yaw,mileage,witness)
      v.steerRate=0
      if(occupied&&!passenger){
        if(spec.cabin||spec.cart){v.steer=next.steer;v.steerRate=next.steerRate}
        else if(!v.axles?.air&&steer!==v.steer){
          const rest=turnForkAtStop(p,e,{p:foot,yaw,pitch,steer:v.steer,roll:v.roll},steer,v,DT/steps,exempt,boundary)
          if(rest){
            foot=rest.p;pitch=rest.pitch;v.steer=steer;v.steerRate=next.steerRate
            if(rest.axles)v.axles=rest.axles;else delete v.axles
          }
        }
      }
      break
    }
    const pivot=spec.cart&&!distance?change*spec.wheelbase:0
    const travel=Math.abs(distance||pivot)
    if(road&&typeof road!=='string'){
      if(!forecast)rollCorners(spec,v,distance,change)
      v.springs=road.springs
    }
    mileage+=travel
    v.frontTravel+=pivot?pivot:spec.cabin?distance/Math.cos(steer):distance*next.frontRatio
    if(contact&&distance&&next.speed){
      const after=humpContact(p.speedHumps,spec,fit.p,{yaw:angle,pitch:fit.pitch,roll,steer,springs:v.springs,axles:fit.axles})
      const speed=humpSpeed(spec,contact,after,next.speed,DT/steps)
      if(load?.delayed)deferred=humpSpeed(spec,contact,after,deferred,DT/steps)
      fit.axles=after.axles=humpRebound(contact,after)
      const ratio=speed/next.speed
      next.change*=ratio;next.lateral*=ratio*ratio
      v.speed=next.speed=speed
      contact=after
    }
    foot=fit.p;pitch=fit.pitch;yaw=angle
    if(fit.axles)v.axles=fit.axles;else delete v.axles
    v.steer=steer;v.steerRate=next.steerRate;v.roll=roll
  }
  if(spec.cabin?.trike&&v.corners&&!forecast)v.frontTravel=v.corners[0]
  v.odometer+=mileage;v.wheelTravel+=mileage*direction
  // Ratchet drive. Forward freewheeling cannot spin the rider's legs.
  // Reverse wheel motion, including during a rolling exit, back-drives the chain.
  if(spec.pedals&&(direction<0||m.forward>0&&!m.brake&&occupied&&!((v.axles?.air??0)&2)))
    v.crank=(v.crank??0)-mileage*direction/(spec.wheelRadius*spec.pedals.ratio)
  if(load?.delayed&&!blocked&&!scrape)v.speed=deferred
  if(!blocked&&load?.block){
    blocked={id:load.block,kind:'contact',speed:incoming}
    // cargo() already limited this stroke to the actual room behind the load.
    v.speed=contactSpeed(v.speed,yaw,mileage)
  }
  const prepareStop=m.brake||!m.forward||v.speed*m.forward<0
  const plant=v.axles?.air!==3&&(Math.abs(v.speed)<.18||prepareStop&&Math.abs(v.speed)<(m.brake?1.69:.63))
  v.support=approach(v.support,plant?1:0,DT*(plant?4.5:3.75))
  v.yaw=yaw;v.pitch=pitch
  if(!occupied&&!v.speed&&v.axles?.air!==3){v.steer=0;v.steerRate=0;if(!spec.cabin&&!spec.cart)v.roll=0;v.support=1}
  return {foot,blocked,scrape}
}
