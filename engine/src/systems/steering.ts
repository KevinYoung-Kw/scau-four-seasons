// SPDX-License-Identifier: MIT
import type {Entity} from '../content/schema'
import {clamp} from '../kernel/math'
import {DT,G,type Vehicle} from '../kernel/protocol'

type Spec=NonNullable<Entity['ride']>
type Rack=Pick<Vehicle,'steer'|'steerRate'>

/** Effective centre steer. cornerSteer converts it back to the inner
 * and outer knuckles for both the physical treads and rendered wheels.
 * The hard limit on the *inside* wheel is 41.54 degrees. The centre
 * angle also stays inside the existing saved steering range. */
export function rackLock(s:Spec){
  const radius=s.wheelbase/Math.tan(.725)+(s.cabin?.trike?0:s.cabin!.track*.5)
  return Math.min(s.cabin!.steeringLimit??.618,Math.atan2(s.wheelbase,radius))
}

/** A steering input asks for a curvature. At walking speed use the
 * rack end stops. At road speed reserve tyre force for cornering, with
 * smooth saturation near the grip limit. A high floor and tall tyres
 * indicate a higher load: seat height is a proxy, not a measured CoG.
 * The accelerator and brakes never read this function's output. */
export function steeringDemand(s:Spec,left:number,speed:number,wet=0,depth=0){
  const high=s.cabin!.loadHeight??Math.max(s.seat[1],1.8*s.wheelRadius)
  // Effective lateral authority for campus driving. The old multiplier
  // capped a coach at 0.56 g even on dry ground. Keep the tall-body cost
  // but let a driver use more of the grip before straightening the wheels.
  const loadLimit=.97*s.cabin!.track/(2*high)
  const grip=Math.min(1.18,loadLimit)*(1-.26*clamp(wet)-.17*clamp(depth/.95))
  const geometry=Math.tan(rackLock(s))
  const force=speed*speed*geometry/(s.wheelbase*G*grip)
  const capacity=geometry/Math.sqrt(Math.sqrt(1+force**4))
  // Scale inside the envelope so a small correction at 70 km/h
  // never consumes all remaining lateral grip.
  return Math.atan(capacity*clamp(left,-1,1))
}

// A removable yoke has a short rack. Use the full available wrist
// stroke for its visual feedback without changing the road wheels.
const displayRatio=(s:Spec)=>s.cabin!.yoke?Math.max(12.5,s.cabin!.steeringRatio):s.cabin!.steeringRatio

/** The rack can move through nearly 300 degrees of shaft rotation in
 * a single steering input. Show it on a short-throw wheel. Hands and
 * rim read this same value, including on an interpolated or paused tick.
 * A linear component preserves small steering inputs. Smoothstep slows
 * the wrists as they approach either lock or cross the centre. */
export const handwheelLimit=Math.PI/4
export function handwheel(s:Spec,steer:number){
  if(s.cabin?.trike)return steer
  const shaft=displayRatio(s)*steer*(.54+.46/(1+5*Math.abs(steer)))
  const u=clamp(shaft/(5*Math.PI/3),-1,1)
  const t=Math.abs(u)
  // Peak slope = (45/300) * 1.15. Even at 34 rad/s on the rack the
  // visible wheel stays under 6 rad/s. The physics only uses rack travel.
  // Limit arc length at the hands, not just shaft rotation. The larger
  // coach wheel travels through a smaller angle for the same reach.
  const p=s.steeringPivot,g=s.grip
  const radius=p?Math.hypot(g[0]-p[0],g[1]-p[1],g[2]-p[2]):0
  const travel=radius?Math.min(handwheelLimit,.11/radius):handwheelLimit
  return travel*u*(.7+.3*t*(3-2*t))
}
const rackSpeed=5.4
function travelRate(s:Spec,steer:number,assist:number){
  // Bound travel using the largest derivative reachable this tick.
  // This also bounds the shaft on the one step which crosses zero.
  const near=Math.max(0,Math.abs(steer)-rackSpeed*DT)
  const ratio=displayRatio(s)*(.54+.46/(1+5*near)**2)
  return Math.min(rackSpeed,(32+2*assist)/ratio)
}

/** Critically damped steering actuator. Shaft travel and speed are
 * bounded even on an instant left/right reversal, with no extra held
 * state to reconstruct after a replay, a pause or a load. */
export function steerCabin(s:Spec,v:Rack,left:number,speed:number,wet=0,depth=0):Rack{
  const demand=left?steeringDemand(s,left,speed,wet,depth):0
  if(demand===v.steer&&!v.steerRate)return {steer:demand,steerRate:0}
  // Short, fast corrections are travel-limited at low speed and
  // damping-limited at road speed. Keep a faster return to centre.
  const omega=(left?38:45)+8*clamp(Math.abs(speed)/10)
  const decay=Math.exp(-omega*DT),error=v.steer-demand
  // A rolling tyre helps unwind an existing lock. Fade this assistance
  // before crossing centre or slowing to a stop. It cannot turn the
  // car on its own, or increase the available cornering force.
  const unwind=clamp(v.steer*error*24)*clamp(Math.abs(speed)/4)
  const limit=travelRate(s,v.steer,unwind)
  const rate=clamp(v.steerRate,-limit,limit),k=rate+omega*error
  const next=demand+(error+DT*k)*decay
  const steer=v.steer+clamp(next-v.steer,-limit*DT,limit*DT)
  const steerRate=clamp((rate-omega*k*DT)*decay,-limit,limit)
  // A legacy save can have positive rack momentum at the end stop.
  // Let it unwind without either overshooting or snapping inward.
  const end=Math.max(rackLock(s),Math.abs(v.steer))
  if(Math.abs(steer)>end)return {steer:Math.sign(steer)*end,steerRate:0}
  if(Math.abs(steer-demand)<.0001&&Math.abs(steerRate)<.004)return {steer:demand,steerRate:0}
  return {steer,steerRate}
}
