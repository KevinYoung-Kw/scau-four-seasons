// SPDX-License-Identifier: MIT
import R from '@dimforge/rapier3d-compat'
import type {Entity,Vec} from '../content/schema'
import type {Physics} from '../kernel/physics'
import {DT,type Vehicle} from '../kernel/protocol'
import {clamp,delta,dot,forward,right,vadd,wave} from '../kernel/math'
import {advanceAxles,cabinShell,forkPoint,toVehicle,vehicleClearance,vehicleQ} from './riding'
import {roadFit} from './suspension'
import {tyreSection} from './tyreSection'
import {cornerSteer,hubX} from './cabin'
import type {Scrape} from './glancing'

type Boundary=(p:Vec,yaw:number,roll:number)=>string|undefined
type Pose={p:Vec;yaw:number;pitch:number;roll:number;steer:number}
type Impact=Pose&{tyre:boolean}
type Manifold={at:Vec;normal:Vec;distance:number;wheel?:number}

/** Resolve the primitive that actually hit at the first blocked fraction.
 * A road triangle or the outside shoulder of a tyre need not touch the
 * vehicle's largest box. Movable contacts keep their own collision path. */
export function cabinWitness(p:Physics,e:Entity,id:string,v:Vehicle,t:Impact):Manifold|undefined{
  if(e.body?.shape!=='box'||!e.ride?.cabin)return
  const s=e.ride,{yaw,pitch,roll,steer}=t
  const at=(offset:Vec)=>vadd(t.p,toVehicle(offset,yaw,pitch,roll))
  if(!t.tyre){
    const q=vehicleQ(yaw,pitch,roll)
    return cabinShell(s,e.body.size,(offset,[w,h,l])=>
      p.staticShapeContact(id,at(offset),new R.Cuboid(w*.5,h*.5,l*.5),q,true))
  }
  for(let i=0;i<4;i++){
    if(i===1&&s.cabin!.trike)continue
    const section=tyreSection(s,i,yaw,pitch,roll,steer)
    if(!section)continue
    const hub=at([hubX(s,i),(i<2?s.frontRadius??s.wheelRadius:s.wheelRadius)+(v.springs?.[i]??0),i<2?s.frontHub![2]:s.rearHub![2]])
    const hit=p.staticShapeContact(id,vadd(hub,section.offset),section.shape,section.rotation,true)
    if(hit&&Math.abs(hit.normal[1])<.32)return {...hit,wheel:i}
  }
}

/** A change in bank on landing can press a corner sideways into a rail.
 * Rejecting the whole fall would leave the unloaded wheels in midair.
 * Resolve only the lateral overlap, refitting every wheel after the move. */
export function settleAlongRail(p:Physics,e:Entity,id:string,v:Vehicle,from:Vec,t:Pose,dt:number,
  clear:(q:Vec,pitch:number,roll:number)=>string|null){
  const side=right(t.yaw),limit=Math.min(.04,from[1]-t.p[1]+.002)
  let shift=0
  // Adjoining rail segments can both touch the body. A stair under
  // the sill may mask the second contact, so probe the flank above it.
  for(let i=0;i<4;i++){
    let hit=cabinWitness(p,e,id,v,{...t,tyre:false})
    if(hit&&hit.normal[1]>.75){
      const q=vadd(t.p,[0,1,0],.12),rail=clear(q,t.pitch,t.roll)
      if(!rail||p.mutable.includes(rail))return
      hit=cabinWitness(p,e,rail,v,{...t,p:q,tyre:false})
    }
    if(!hit||hit.distance>0||Math.abs(hit.normal[1])>.25)return
    const across=dot(hit.normal,side)
    if(Math.abs(across)<.9)return
    const correction=(.0004-hit.distance)/across
    shift+=correction
    if(Math.abs(shift)>limit)return
    const base=vadd(t.p,side,correction)
    if(p.outside(base))return
    const fit=roadFit(p,e.ride!,from,base,t.yaw,v,t.steer,v.speed,dt,0)
    if(typeof fit==='string'||fit.p[1]>=from[1])return
    const next=clear(fit.p,fit.pitch,fit.roll)
    if(!next)return {fit,hit:null}
    if(p.mutable.includes(next))return
    t={...t,...fit}
    const contact=cabinWitness(p,e,next,v,{...t,tyre:false})
    if(contact&&contact.normal[1]>.75)return {fit,hit:next}
    id=next
  }
}

/** Both axles can be at full droop while the floor is supported on a
 * planter. Require a real upward static contact inside the skid margin
 * before accepting low-speed driver input with unloaded wheels. */
export function onSkid(p:Physics,e:Entity,v:Vehicle,foot:Vec){
  const at:Vec=[foot[0],foot[1]-.006,foot[2]]
  const id=vehicleClearance(p,e,at,v.yaw,v.pitch,v.steer,true,v.roll)
  if(!id||p.mutable.includes(id))return false
  const hit=cabinWitness(p,e,id,v,{...v,p:at,tyre:false})
  return !!hit&&hit.normal[1]>.5
}

/** At parking speed a tyre can scrub when a post prevents the full
 * steering arc. Keep the rack angle and retry only the blocked slice.
 * A corner can report either face normal, so test the new pose itself. */
export function cabinRelease(p:Physics,e:Entity,id:string,v:Vehicle,from:Pose,t:Impact,
 dt:number,change:number,loadRoll:number,pushable:string[],boundary:Boundary){
  if(e.body?.shape!=='box')return
  const hit=cabinWitness(p,e,id,v,t)
  if(!hit||hit.distance<-.08||Math.abs(hit.normal[1])>.32)return
  const s=e.ride!,{speed}=v,{steer}=t,dir=Math.sign(speed),distance=speed*dt
  const offset=delta(hit.at,from.p),side=dot(offset,right(from.yaw))
  const [width,,length]=e.body.size
  const flank=Math.abs(side)>width*.45&&Math.abs(dot(offset,forward(from.yaw)))<length*.48
  // Try straight rolling before applying any side correction. The gap
  // to the opposite guide can be even narrower than the contact skin.
  const trials:[number,boolean][]=change?[[.5,false],[0,false]]:[]
  if(flank)trials.push([0,true])
  // Spring rebound on a kerb or a tilted trike fork can swing a corner
  // into the wall faster than the first powered step can pull away.
  // Separate only an outward drive against this measured contact.
  const separating=dir*dot(hit.normal,forward(from.yaw))>.8&&
    hit.distance<0&&hit.distance>-.006
  if(separating&&!flank)trials.push([1,true])
  for(const [scale,scrub] of trials){
    const angle=change*scale
    const arc=advanceAxles(s,from.p,from.yaw,from.pitch,distance,angle)
    let guess=arc.p
    if(scrub&&separating&&!flank){
      guess=vadd(guess,hit.normal,.00025-hit.distance)
    }else if(scrub){
      // Follow a panel without rounding into it. At a tyre edge, remove
      // inward motion but never turn a head-on stop into sideways travel.
      const pad=Math.min(.00035,Math.abs(distance))
      if(hit.wheel===undefined)guess=vadd(guess,right(from.yaw),-Math.sign(side)*pad)
      else{
        const [x,,z]=hit.normal,len=Math.hypot(x,z)
        if(!(len>.75))continue
        const n:Vec=[x/len,0,z/len]
        const inward=Math.max(0,-dot(delta(guess,from.p),n))
        if(inward>.9*Math.abs(distance))continue
        guess=vadd(guess,n,inward+pad)
      }
    }
    if(p.outside(guess)||p.outside(vadd(guess,forward(arc.yaw),.65*dir)))continue
    const fit=roadFit(p,s,from.p,guess,arc.yaw,{...v,yaw:from.yaw,pitch:from.pitch},steer,speed,dt,loadRoll*scale)
    if(typeof fit==='string'||boundary(fit.p,arc.yaw,fit.roll)||
      vehicleClearance(p,e,fit.p,arc.yaw,fit.pitch,steer,true,fit.roll,pushable))continue
    const travel=dot(delta(fit.p,from.p),forward(from.yaw+angle*.5,from.pitch))
    return {fit,yaw:arc.yaw,angle,distance:dir*clamp(dir*travel,0,Math.abs(distance))}
  }
}

function localPoint(impact:Impact,at:Vec):Vec{
  const d=delta(at,impact.p),{yaw,pitch,roll}=impact
  const local=(axis:Vec)=>dot(d,toVehicle(axis,yaw,pitch,roll))
  return [local([1,0,0]),local([0,1,0]),local([0,0,1])]
}

/** Resolve only the remaining time of this integration slice. For a
 * stationary surface the incoming contact velocity is v + omega x r.
 * A normal impulse at the actual lever arm also changes yaw. I/m is the
 * rectangular shell's yaw inertia per unit mass. Refit every tyre and
 * recheck all clearance before accepting the resulting pose. */
export function cabinGraze(p:Physics,e:Entity,id:string,v:Vehicle,from:Pose,t:Impact,desired:Pose,
 dt:number,change:number,loadRoll:number,occupied:boolean,pushable:string[],boundary:Boundary){
  const s=e.ride!,speed=v.speed,dir=Math.sign(speed)
  if(!speed||dt<=0||v.axles?.air===3||e.body?.shape!=='box')return
  const hit=cabinWitness(p,e,id,v,t)
  if(!hit||hit.distance<-.08||Math.abs(hit.normal[1])>.32)return
  const {at,normal}=hit,len=Math.hypot(normal[0],normal[2])
  if(!(len>.75))return
  const n:Vec=[normal[0]/len,0,normal[2]/len],axis=forward(from.yaw),incidence=dot(axis,n)
  const parallel=Math.sqrt(Math.max(0,1-incidence*incidence))
  // A head-on collision stops rather than using propulsion to turn an
  // otherwise stationary car. The same test applies to the rear bumper.
  if(parallel<=Math.abs(incidence)*.78)return
  const arc=advanceAxles(s,from.p,from.yaw,from.pitch,speed*dt,change)
  const offset=delta(at,t.p),lever=offset[2]*n[0]-offset[0]*n[2]
  // Include roll at the roof, pitch at the bumpers and steering at the
  // leading edge of each tyre. Centre velocity alone can point outwards
  // while the corner still rotates into the obstacle.
  const q=localPoint(t,at),{steer}=desired
  const placed=(pose:Pose)=>{
    let point=q
    if(hit.wheel!==undefined){
      const i=hit.wheel
      const hub:Vec=[hubX(s,i),(i<2?s.frontRadius??s.wheelRadius:s.wheelRadius)+(v.springs?.[i]??0),i<2?s.frontHub![2]:s.rearHub![2]]
      const turn=cornerSteer(s,pose.steer,i)-cornerSteer(s,t.steer,i)
      if(s.cabin!.trike&&i<2){
        const p=s.steeringPivot!
        point=vadd(hub,delta(forkPoint(s,vadd(p,delta(q,hub)),turn),p))
      }else point=vadd(hub,toVehicle(delta(q,hub),turn,0))
    }
    return vadd(pose.p,toVehicle(point,pose.yaw,pose.pitch,pose.roll))
  }
  // Separating wheels can still graze a surface within the contact skin.
  // Recheck clearance but never inject an impulse, or sound, on release.
  const incoming=Math.max(0,-dot(delta(placed({...desired,p:arc.p}),placed(from)),n))
  const [width,,length]=e.body.size,inertia=(width*width+length*length)/12
  const recoil=incoming*lever/(inertia+lever*lever)
  for(const [spin,margin] of [[recoil,.0016],[recoil,.006],[0,.009]]){
    const yaw=wave(arc.yaw+spin),angle=wave(yaw-from.yaw)
    const pad=Math.min(margin,Math.abs(speed)*DT*.2)
    const guess=vadd(arc.p,n,incoming-lever*spin+pad)
    if(p.outside(guess)||p.outside(vadd(guess,forward(yaw),.65*dir))||boundary(guess,yaw,from.roll))continue
    const fit=roadFit(p,s,from.p,guess,yaw,{...v,yaw:from.yaw,pitch:from.pitch},steer,speed,dt,loadRoll)
    if(typeof fit==='string'||boundary(fit.p,yaw,fit.roll)||vehicleClearance(p,e,fit.p,yaw,fit.pitch,steer,occupied,fit.roll,pushable))continue
    // Speed is longitudinal. Preserve its tangential projection as the
    // body aligns, with a small loss to friction while pressed against the
    // surface. Sliding sideways does not drive the axle or the odometer.
    const face=dot(forward(yaw),n),tangent=Math.sqrt(Math.max(0,1-face*face))
    const velocity=dir*Math.max(0,Math.abs(speed)*parallel/Math.max(parallel,tangent)-.18*incoming)
    const travel=clamp(dir*dot(delta(fit.p,from.p),forward(from.yaw+angle*.5,from.pitch)),0,Math.abs(speed)*dt)
    const scrape:Scrape|undefined=incoming?{id,at,normal:n,speed,normalSpeed:incoming/dt,...hit.wheel!==undefined&&{wheel:hit.wheel}}:undefined
    return {...fit,yaw,angle,velocity,travel,scrape}
  }
}
