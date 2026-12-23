// SPDX-License-Identifier: MIT
// Mechanical work along accepted wheel tracks. Heights are measured above
// the local road, whose longitudinal grade is already in the drive model.
import type {Entity,Vec} from '../content/schema'
import {humpBase,humpHeight,nearHump,type SpeedHump} from '../content/speedHumps'
import {clamp,forward,right,vadd} from '../kernel/math'
import {G,type Corners,type Vehicle} from '../kernel/protocol'
import {cornerSteer,hubX} from './cabin'
import {forkPoint,toVehicle} from './riding'

type Spec=NonNullable<Entity['ride']>
type Pose=Pick<Vehicle,'yaw'|'pitch'|'roll'|'steer'|'axles'|'springs'>
type Contact={heights:Corners;loose:number;axles?:Vehicle['axles']}
const zeta=.45
const release=Math.exp(-zeta*Math.PI/(2*Math.sqrt(1-zeta*zeta)))

// A tyre rolls up the tangent before the hub reaches the rise. Evaluate
// the upper envelope of the tyre circle and the authored cross-section.
// Points farther than reach from the hub cannot lift even a small wheel.
function lift(h:SpeedHump,q:Vec,yaw:number,r:number){
  const run=forward(yaw),a=Math.min(r,h.height)
  const reach=Math.sqrt(a*(2*r-a))
  let high=0
  for(let k=-8;k<=8;k++){
    const d=k*reach/8
    const y=humpHeight(h,q[0]+d*run[0],q[2]+d*run[2])
    if(y>high)high=Math.max(high,y-(r-Math.sqrt(Math.max(0,r*r-d*d))))
  }
  return high
}

/** Same hub, steering trail and corner ordering as rollAxles and roadFit.
 * Keep axle load split across two slots even for a single front tyre. */
export function humpContact(humps:readonly SpeedHump[],s:Spec,foot:Vec,v:Pose):Contact{
  const heights:Corners=[0,0,0,0]
  let loose=0
  const bike=!s.cabin&&!s.cart
  for(let i=0;i<4;i++){
    const front=i<2,bit=1<<i
    if((v.axles?.air??0)&(front?1:2)||v.axles?.falling?.[i]){
      loose|=bit
      continue
    }
    if(i%2&&(bike||front&&s.cabin?.trike)){
      heights[i]=heights[i-1]
      if(loose&(bit>>1))loose|=bit
      continue
    }
    const r=front?s.frontRadius??s.wheelRadius:s.wheelRadius
    const hub=(front?s.frontHub:s.rearHub)??[0,r,(front?-1:1)*s.wheelbase/2]
    const turn=bike?front?v.steer:0:cornerSteer(s,v.steer,i)
    let local:Vec
    if(bike)local=turn?forkPoint(s,hub,turn):hub
    else{
      local=[hubX(s,i),r+(v.springs?.[i]??0),hub[2]]
      if(s.cart&&front){
        local[0]+=Math.sin(turn)*s.cart.trail
        local[2]+=(Math.cos(turn)-1)*s.cart.trail
      }
    }
    const trike=s.cabin?.trike
    const offset=bike?s.tyres?.[i/2]?.offsetX:
      front&&trike?trike.front.offsetX:((trike?trike.rear[i-2]:s.cabin?.tyres?.[i])?.outset??0)*(i%2?1:-1)
    if(offset)local=vadd(local,right(turn),offset)
    const q=vadd(foot,toVehicle(local,v.yaw,v.pitch,v.roll))
    // Adjacent gate strips can be under different axles on the same tick.
    const h=nearHump(humps,q[0],q[2],r)
    if(!h)continue
    const y=lift(h,q,v.yaw+turn,r)
    // Exclude a different deck crossing the same XZ, and wheels lifted
    // clear by the rest of the chassis when suspension travel runs out.
    if(Math.abs(q[1]-r-humpBase(h,q[0],q[2])-y)>.048)loose|=bit
    else heights[i]=y
  }
  return {heights,loose,axles:v.axles}
}

/** Remove the bump's contribution to chassis pitch before calling the
 * ordinary gradient controller. Wheel work accounts for it separately. */
export function roadPitch(s:Spec,pitch:number,contact:Contact){
  const [fl,fr,rl,rr]=contact.heights
  const dh=(fl+fr-rl-rr)*.5
  return dh?Math.asin(clamp(Math.sin(pitch)-dh/s.wheelbase,-1,1)):pitch
}

/** The tyre sweep reports the speed of the *hub* up the ramp. Only
 * part of that impulse reaches the frame. Approximate the rebound by
 * a quarter-cycle of damped free oscillation on transfer, once per
 * axle. Continue with ordinary ballistic motion afterwards. */
export function humpRebound(before:Contact,after:Contact){
  const a=after.axles
  if(!a?.air)return a
  const leaving=a.air&~(before.axles?.air??0)
  const [fl,fr,rl,rr]=before.heights
  const front=leaving&1&&fl+fr&&a.front>0?a.front*release:a.front
  const rear=leaving&2&&rl+rr&&a.rear>0?a.rear*release:a.rear
  return front===a.front&&rear===a.rear?a:{...a,front,rear}
}

/** In J/kg, gravity exchanges g dh with rolling kinetic energy. A
 * viscous suspension dissipates c/m * (dh/dt)^2 dt. Use an estimated
 * damping ratio 0.45 and natural frequencies of 2.0 / 3.0 / 4.0 Hz
 * (cabin, cycle, unsprung caster). No force while a wheel is airborne. */
export function humpSpeed(s:Spec,before:Contact,after:Contact,speed:number,dt:number){
  if(!speed||dt<=0)return speed
  const damping=2*zeta*2*Math.PI*(s.cabin?2:s.cart?4:3)
  const front=clamp(((s.rearHub?.[2]??s.wheelbase*.5)-s.offset[2])/s.wheelbase)
  let work=0
  for(let i=0;i<4;i++){
    const bit=1<<i
    if(before.loose&bit)continue
    const share=(i<2?front:1-front)*.5
    if(after.loose&bit){
      // Pay for positive vertical speed at takeoff exactly once. Gravity
      // acts on that velocity in flight and touchdown is inelastic.
      const air=after.axles
      if(air&&before.heights[i]>0&&(air.air&(i<2?1:2))){
        // Use the last *supported* velocity. On full release rollAxles
        // has already damped pitch and integrated one gravity step.
        const launch=before.axles??air
        const vy=Math.max(0,i<2?launch.front:launch.rear)
        work+=share*.5*vy*vy
      }
      continue
    }
    const dh=after.heights[i]-before.heights[i]
    work+=share*(G*dh+damping*dh*dh/dt)
  }
  if(!work)return speed
  const energy=speed*speed-2*work
  // Preserve a rolling cart's existing coast allowance. A downhill
  // return must stay inside the speed range of a valid saved machine.
  const limit=Math.max(Math.abs(speed),s.maxSpeed,2.55)
  return energy>0?Math.sign(speed)*Math.min(limit,Math.sqrt(energy)):0
}
