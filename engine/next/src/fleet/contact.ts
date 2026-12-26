// SPDX-License-Identifier: MIT
import {bar} from './bar'
import {Vector3} from 'three'
import {ankleY,seatHipY,type PoseFrame} from '../pose'
import {steeringAngle} from './render'
import type {Motor} from '../drive'
import type {Vec} from './schema'

// Coordinates relative to the actor's unscaled origin, before the combined
// vehicle bank and seat yaw are applied. Occupants facing aft retain +X left.
export function seated(c:Motor,index:number):Partial<PoseFrame>{
 const m=c.mount!,seat=m.seats[index],s=m.steering
 const yaw=-(seat.yaw??0),cs=Math.cos(yaw),sn=Math.sin(yaw)
 const relative=([x,y,z]:Vec):Vec=>{
   x-=seat.hip[0];z-=seat.hip[2]
   return [x*cs+z*sn,y-seat.hip[1]+seatHipY,z*cs-x*sn]
 }
 const out:Partial<PoseFrame>={passenger:index!==0,rear:m.kind==='car'&&seat.hip[2]<m.seats[0].hip[2]-.48,mountPlant:1,mountFeet:seat.feet.map(([x,y,z])=>relative([x,y+ankleY,z])) as [Vec,Vec]}
 if(!index){
   const axis=new Vector3(...s.axis).normalize(),pivot=new Vector3(...s.pivot)
   out.mountHands=s.grips.map((p,i)=>{if(m.kind==='trike')return relative(bar(m,i,c.steer))
     const v=new Vector3(...p).sub(pivot).applyAxisAngle(axis,steeringAngle(m,c.steer)).add(pivot)
     return relative([v.x,v.y+.009,v.z-.066])
   }) as [Vec,Vec]
   out.mountHold=1
 }
 return out
}
