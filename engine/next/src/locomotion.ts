// SPDX-License-Identifier: MIT
import {approach,clamp,delta} from './ground'
import type {Person} from './sim'
import type {Intent} from './mind'
import type {Object3D} from 'three'

// Public campus skin fitted to the movement skeleton, metres per model unit.
export const campusScale=.91655

// CMU cycle durations with root travel scaled to the unbound C02 chain.
// Units: seconds per complete left-right pair, metres per step.
export const takes={
 walk:{cycle:58/60,step:.719},jog:{cycle:48/60,step:.973},
 run:{cycle:43/60,step:1.26},low:{cycle:70/60,step:.441}
}
const baseLeg=.731813
export function dimensions(root:Object3D){
 const offset=(part:string)=>{
   const j=root.getObjectByName(part)
   if(!j)throw Error('Missing joint '+part)
   return j.position
 }
 const leg=(s:string)=>offset(s+'LowerLeg').length()+offset(s+'Foot').length()
 const arm=(s:string)=>offset(s+'LowerArm').length()+offset(s+'Hand').length()
 const legs=(leg('left')+leg('right'))*.5
 return {legs,strideScale:legs/baseLeg,reach:Math.min(arm('left'),arm('right')),
  hips:offset('leftUpperLeg').distanceTo(offset('rightUpperLeg')),
  shoulders:Math.abs(offset('leftShoulder').x-offset('rightShoulder').x)+Math.abs(offset('leftUpperArm').x-offset('rightUpperArm').x)}
}
export type Dimensions=ReturnType<typeof dimensions>
const speed=(c:typeof takes.walk)=>c.step*2/c.cycle
const walk=speed(takes.walk),jog=speed(takes.jog),run=speed(takes.run)
export const pace={walk:1.46,run:5.46,low:speed(takes.low),turn:5.6,lower:.57,rise:.54,
  jump:.296,leap:.156,land:.425,wave:2.15,kick:.735,sit:1.23,stand:.96}
const t=(v:number,a:number,b:number)=>clamp((v-a)/(b-a))
export const ease=(u:number)=>u*u*(3-2*u)
export function gaitAt(v:number){
 const a=t(v,walk,jog),b=t(v,jog,run)
 const step=takes.walk.step+(takes.jog.step-takes.walk.step)*a+(takes.run.step-takes.jog.step)*b+.201*Math.max(0,v-run)
 return {jog:ease(a),run:ease(b),step}
}

// Body yaw and centre of mass have independent rates. On sharp reversals
// brake on the loaded foot and let the gaze lead the turn. Don't send a
// stationary runner backwards while the pose still faces forward.
export function steer(a:Person,b:Intent,dt:number){
 const walking=Math.hypot(b.vx,b.vz)>.04
 const target=b.yaw??(walking?Math.atan2(b.vx,b.vz):a.yaw)
 const error=delta(target-a.yaw)
 const evading=b.priority==='hazard'
 const bound=evading?8.4:a.grounded?pace.turn-.94*a.crouch:3.3
 const spin=Math.sign(error)*Math.min(bound,Math.sqrt(52*Math.abs(error)),Math.abs(error)*12)
 a.turn=approach(a.turn,spin,dt*(evading?58:38))
 const turn=a.turn*dt
 a.yaw+=turn*error>0&&Math.abs(turn)>Math.abs(error)?error:turn
 if(Math.abs(error)<.008&&Math.abs(a.turn)<.38)a.turn=0
 a.look=clamp(delta((b.look??target)-a.yaw),-1,1)
 const alignment=evading||b.yaw!==undefined?1:ease(clamp((Math.cos(delta(target-a.yaw))+.23)/1.01))
 const factor=a.kick||a.pause>0?0:alignment
 const dx=b.vx*factor-a.vx,dz=b.vz*factor-a.vz
 const braking=dx*a.vx+dz*a.vz<-.012
 const rate=!a.grounded?3.4:evading?17:braking?16.2:a.low?5.3:12.8
 const alpha=Math.min(1,rate*dt/Math.max(.0001,Math.hypot(dx,dz)))
 a.vx+=dx*alpha;a.vz+=dz*alpha
}
