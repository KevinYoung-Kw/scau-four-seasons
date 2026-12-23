// SPDX-License-Identifier: MIT
import type {Entity,Vec} from '../content/schema'
import {cabinTicks,RADIUS,type Transition,type Vehicle} from '../kernel/protocol'
import {toVehicle} from './riding'
import {handwheel} from './steering'
import {approach,clamp,delta,dist,vadd} from '../kernel/math'

type Spec=NonNullable<Entity['ride']>
// Save records retain their existing FL/FR/RL/RR layout. A single
// steering wheel occupies both front slots but has just one contact.
export const frontTrack=(s:Spec)=>s.cabin?.trike?0:(s.cart??s.cabin!).track
export const rearTrack=(s:Spec)=>s.cart?.rearTrack??s.cabin!.rearTrack??s.cabin!.track
export const hubX=(s:Spec,i:number)=>(i%2?1:-1)*.5*(i<2?frontTrack(s):rearTrack(s))
export function cornerSteer(s:Spec,steer:number,index:number){
  if(index>=2||!steer)return 0
  if(s.cabin?.trike)return steer
  const k=Math.tan(steer),side=k*frontTrack(s)/(2*s.wheelbase)
  return Math.atan2(k,index===0?1-side:1+side)
}
/** Signed yaw is positive for a left turn. On a constant-radius arc,
 * velocity at wheel (x,z), in units of rear centre speed, is
 * (-(zRear-z)*curvature, -(1+x*curvature)). The wheels turn into that
 * vector and travel at its magnitude, including when reversing. */
export function cabinWheels(s:Spec,v:Vehicle){
  return {
    FL:{steer:v.casters?.[0]??cornerSteer(s,v.steer,0),travel:v.corners?.[0]??v.frontTravel},
    FR:{steer:v.casters?.[1]??cornerSteer(s,v.steer,1),travel:v.corners?.[1]??v.frontTravel},
    RL:{steer:0,travel:v.corners?.[2]??v.wheelTravel},
    RR:{steer:0,travel:v.corners?.[3]??v.wheelTravel}
  }
}
/** Integrate the accepted arc only. A blocked or ghost prediction has no
 * rolling distance. Never derive the total from wrapped endpoint yaws. */
export function rollCorners(s:Spec,v:Vehicle,ds:number,da:number){
  const side=da*frontTrack(s)*.5,cross=da*s.wheelbase
  const rear=da*hubX(s,3)
  const m=v.corners??=[v.frontTravel,v.frontTravel,v.wheelTravel,v.wheelTravel]
  const spin=!!s.cart&&!ds&&!!da
  const direction=spin?1:Math.sign(ds)
  if(s.cart&&(ds||da)){
    const forks=v.casters??=[0,0]
    // During a standing pivot the rear wheels counter-rotate. The
    // trailing fronts swivel across the basket, tangent to their arcs.
    for(let i=0;i<2;i++){
      const angle=Math.atan2(direction*cross,direction*(ds+(i?side:-side)))
      forks[i]=approach(forks[i],angle,Math.hypot(ds+(i?side:-side),cross)/Math.max(.02,s.cart.trail))
    }
  }
  if(s.cabin?.trike){
    // Lateral load moves the front hub off the centre line even on a
    // level road. Its signed radius from the turn centre changes too.
    const r=(s.frontRadius??s.wheelRadius)+(v.springs?.[0]??0)
    const x=-r*Math.sin(v.roll)
    m[0]+=direction*Math.hypot(ds+x*da,cross)
    m[1]=m[0]
  }else{
    m[0]+=direction*Math.hypot(ds-side,cross)
    m[1]+=direction*Math.hypot(ds+side,cross)
  }
  m[2]+=ds-rear;m[3]+=ds+rear
}
export const steeringTurn=(s:Spec,v:Vehicle)=>handwheel(s,v.steer)
const curve=(x:number)=>x*x*(3-2*x)
export function cabinDoor(t:Transition){
  const p=t.kind==='mount'?t.index/t.duration:1-t.index/t.duration
  // Holding up a yoke extends the open interval, not the opening motion.
  const scale=t.column?t.duration/cabinTicks:1
  return curve(clamp((p*scale-.015)/.19))*curve(clamp((1-p)*scale/.18))
}

type Orientation=Pick<Vehicle,'yaw'|'pitch'|'roll'|'cartSeat'>
export const pilotLocal=(s:Spec,inCart=false):Vec=>inCart&&s.cart?
  [0,0,s.basket!.floor[2]-.26*s.basket!.base[1]]:[s.seat[0],0,s.seat[2]]
// A vertical capsule on a slope rests above a point ray. Preserve the
// axle origin exactly by subtracting the same clearance on the way back.
function soleLift(s:Spec,v:Orientation){
  return s.cart&&!v.cartSeat?RADIUS*(1/(Math.cos(v.pitch)*Math.cos(v.roll))-1):0
}
/** The player lives below the seat, rather than under the geometric
 * centre of an eight metre body. The drivetrain keeps an axle origin. */
export function pilot(foot:Vec,s:Spec,v:Orientation):Vec{
  if(!s.cabin&&!s.cart)return foot
  const p=vadd(foot,toVehicle(pilotLocal(s,!!v.cartSeat),v.yaw,v.pitch,v.roll))
  p[1]+=soleLift(s,v)
  return p
}
export function chassisCenter(driver:Vec,s:Spec,v:Orientation):Vec{
  if(!s.cabin&&!s.cart)return driver
  const p=delta(driver,toVehicle(pilotLocal(s,!!v.cartSeat),v.yaw,v.pitch,v.roll))
  p[1]-=soleLift(s,v)
  return p
}
export function cabinEntries(foot:Vec,s:Spec,v:Orientation){
  return s.cabin!.entry.map(pt=>vadd(foot,toVehicle(pt,v.yaw,v.pitch,v.roll)))
}
export function interactAt(foot:Vec,s:Spec,v:Orientation,visitor:Vec){
  const entry=cabinEntries(foot,s,v).sort((a,b)=>dist(a,visitor)-dist(b,visitor))[0]
  return vadd(entry,[0,1.04,0])
}

/** Both hands stay at the same places on the material rim. Seat them
 * just above the button clusters, clear of the moving spokes. */
export const rimRest=27*Math.PI/180
export function rimHandoff(turn:number,side:number,yoke=false){
  return {turn:yoke?turn:turn+side*rimRest,release:0}
}
export function rimGrip(turn:number,side:number,yoke=false){
  return {turn:rimHandoff(turn,side,yoke).turn,lift:0}
}
