// SPDX-License-Identifier: MIT
import type {Entity,Vec} from '../content/schema'
import type {Physics} from '../kernel/physics'
import type {Vehicle} from '../kernel/protocol'
import {clamp,delta,dot,forward,look,mul,plane,vadd,wave,zero} from '../kernel/math'
import {rollAxles} from './axles'
import {bikeProfile,toVehicle,vehicleClearance,vehicleQ} from './riding'

export type Witness={normal:Vec;at:Vec;wheel?:number}
export type Scrape=Witness&{id:string;speed:number;normalSpeed:number}
type Pose={p:Vec;yaw:number;pitch:number;roll:number;steer:number}
type Solid=(p:Vec,yaw:number,roll:number)=>string|undefined

/** A turned front tyre can roll a few millimetres closer to a wall
 * than the same tyre straight ahead. A raked fork also changes the pitch
 * of the frame and can push the rear rack against a wall at increasing
 * lock. Bound the relief by the steering change, never by elapsed time. */
export function turnForkAtStop(p:Physics,e:Entity,prev:Pose,steer:number,v:Vehicle,dt:number,
                               pushable:string[],boundary:Solid){
  const {yaw,roll}=prev
  let pitch=prev.pitch
  const trial=(at:Vec)=>{
    const fit=rollAxles(p,e.ride!,prev,at,yaw,steer,roll,v.axles,0,dt)
    if(typeof fit==='string')return fit
    if(fit.axles?.air||p.outside(fit.p)||boundary(fit.p,yaw,roll))return
    pitch=fit.pitch
    return vehicleClearance(p,e,fit.p,yaw,fit.pitch,steer,true,roll,pushable)||fit
  }
  const first=trial(prev.p)
  if(typeof first!=='string')return first
  if(first==='road.edge'||p.mutable.includes(first))return
  const axis=forward(yaw,prev.pitch)
  // A tyre-only cast has no shell witness. It is the front contact
  // that changes with steer. A rear shell contact pushes the other way.
  const hit=bikeWitness(p,e,first,{...prev,pitch,steer},true)
  if(hit&&Math.abs(hit.normal[1])>.32)return
  const alignment=hit?dot(hit.normal,axis):0
  const sign=alignment>0?1:-1
  const change=Math.abs(steer)-Math.abs(prev.steer)
  let limit=Math.min(.004,Math.abs(change)*.05)
  if(change>=0){
    // Only a rear-facing wall can repel the rack forward. A side rail,
    // another vehicle or the front tyre itself must still stop the turn.
    if(!change||alignment<.7||e.body?.shape!=='box'||pitch<=prev.pitch)return
    limit=Math.min(limit,(pitch-prev.pitch)*e.body.size[1]/alignment+.0001)
  }
  for(const d of [.00025,.0005,.001,.002,.004]){
    const fit=trial(vadd(prev.p,axis,sign*Math.min(d,limit)))
    if(fit&&typeof fit!=='string')return fit
    if(d>=limit)break
  }
}

export function bikeWitness(p:Physics,e:Entity,id:string,trial:Pose,occupied:boolean){
  if(!e.ride||e.body?.shape!=='box')return
  const {p:foot,yaw,pitch,roll,steer}=trial,[w,h,l]=e.body.size
  const q=vehicleQ(yaw,pitch,roll)
  const size:Vec=[w+.015+.19*Math.abs(steer),h-.12,l+.112]
  const atHull=(offset:Vec,size:Vec)=>p.staticContact(id,vadd(foot,toVehicle(offset,yaw,pitch,roll)),size,q)
  let h1=e.ride.clearance?bikeProfile(e.ride,h,size,steer,atHull):atHull([0,h*.5+.06,.04],size)
  // The rider's shoulders can be wider than the narrow scooter. Resolve
  // against the shape that actually touched, including the upright envelope.
  if(occupied&&(!h1||h1.distance>=-.0001)){
    const shoulder=vadd(foot,toVehicle([0,e.ride.seat[1]+.49,e.ride.seat[2]-.132],yaw,pitch,roll))
    h1=p.staticContact(id,shoulder,[.61,1.07,.67],q)??h1
  }
  if(Math.abs(roll)>.018&&(!h1||h1.distance>=-.0001)){
    const up=vehicleQ(yaw,pitch),extent:Vec=[.628,1.674,l+.104]
    const upright=(offset:Vec,size:Vec)=>p.staticContact(id,vadd(foot,toVehicle(offset,yaw,pitch)),size,up)
    h1=(e.ride.clearance?.frontHalfWidth?bikeProfile(e.ride,1.807,extent,steer,upright,.133):upright([0,.97,.04],extent))??h1
  }
  return h1
}

/** Only called after a real solid hit. Preserve travel parallel to a surface,
 * aligning the wheelbase over several ticks instead of snapping its yaw.
 * Each replacement pose passes the normal tyre, rider and boundary tests. */
export function graze(p:Physics,e:Entity,id:string,prev:Pose,trial:Pose,vehicle:Vehicle,dt:number,
                      occupied:boolean,pushable:string[],boundary:Solid){
  const speed=vehicle.speed
  if(!e.ride||e.body?.shape!=='box')return
  if(!speed&&vehicle.axles?.air===3&&trial.p[1]<prev.p[1]&&!p.mutable.includes(id)){
    // With no tyre support there is no traction to separate the rider
    // from a side wall. Let gravity settle the frame along a near-tangent
    // contact, removing at most a millimetre of side overlap. A loaded
    // wheel, powered motion or a ledge under the frame cannot use this.
    const hit=bikeWitness(p,e,id,trial,occupied)
    if(!hit||Math.abs(hit.normal[1])>.2||Math.abs(hit.distance)>.001)return
    const {yaw,steer,roll}=trial
    const base=vadd(prev.p,[hit.normal[0],0,hit.normal[2]],.0014-hit.distance)
    if(p.outside(base)||boundary(base,yaw,roll))return
    const fit=rollAxles(p,e.ride,prev,base,yaw,steer,roll,vehicle.axles,0,dt)
    if(typeof fit==='string'||fit.p[1]>=prev.p[1]||vehicleClearance(p,e,fit.p,yaw,fit.pitch,steer,occupied,roll,pushable))return
    return {p:fit.p,pitch:fit.pitch,axles:fit.axles,yaw,velocity:0,travel:0}
  }
  if(!speed||vehicle.axles?.air===3)return
  const h1=bikeWitness(p,e,id,trial,occupied)
  const {p:foot,yaw,pitch,roll,steer}=trial
  if(!h1||h1.distance<-.095||Math.abs(h1.normal[1])>.29)return
  const {at,normal}=h1,dir=Math.sign(speed),amount=Math.hypot(normal[0],normal[2])
  if(amount<.5)return
  const n:Vec=[normal[0]/amount,0,normal[2]/amount]
  const run=forward(yaw),out=dot(n,run)
  const along=vadd(run,n,-out),grip=Math.hypot(along[0],along[2])
  // A perpendicular impact cannot maintain longitudinal velocity. Do not
  // let nearly head-on contact turn the steering by itself from a standstill.
  if(grip<=Math.abs(out)*.55||dir*out>.06)return
  const tangent=mul(along,1/grip)
  const deviation=wave(look(zero(),tangent)-yaw)
  const maxTurn=Math.min(3.56,Math.abs(speed)*2/e.ride.wheelbase)*dt
  const travel=Math.abs(speed)*dt*grip*Math.cos(pitch)
  const target=vadd(prev.p,tangent,travel*dir)
  const shift=dot(delta(target,foot),n)
  const pad=clamp(.0014-h1.distance-shift,0,Math.min(.018,travel*.58))
  for(const turn of [clamp(deviation,-maxTurn,maxTurn),0]){
    const angle=wave(yaw+turn)
    const base=vadd(target,n,pad)
    if(p.outside(base)||p.outside(vadd(base,forward(angle),.65*dir))||boundary(base,angle,roll))continue
    const fit=rollAxles(p,e.ride,prev,base,angle,steer,roll,vehicle.axles,speed,dt)
    if(typeof fit==='string'||vehicleClearance(p,e,fit.p,angle,fit.pitch,steer,occupied,roll,pushable))continue
    // Resolve only the lost normal momentum each substep, not the entire
    // vehicle speed. Scrubbing against a surface dissipates a little energy.
    const remain=grip/Math.max(grip,Math.cos(deviation-turn))
    const velocity=speed*remain*(1-.15*Math.abs(turn)-dt*.24*Math.abs(out))
    const scrape:Scrape={id,at,normal:n,speed,normalSpeed:Math.abs(speed*out)}
    return {p:fit.p,pitch:fit.pitch,axles:fit.axles,yaw:angle,velocity,scrape,travel:Math.min(plane(prev.p,fit.p),Math.abs(speed)*dt)}
  }
}
