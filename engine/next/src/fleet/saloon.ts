// SPDX-License-Identifier: MIT
// The same continuous path is sampled in either direction. No progress,
// handle ownership, or footstep state is stored in the renderer.
import {Euler,Quaternion,Vector3} from 'three'
import {aperture,smooth,boardThrough,stagedFoot,stepAway} from '../boarding'
import {clamp,type P} from '../ground'
import {type PoseFrame} from '../pose'
import type {Motor} from '../drive'
import type {Person} from '../sim'
import {seated} from './contact'
import type {Vec} from './schema'

const ramp=(t:number,a:number,b:number)=>smooth((t-a)/(b-a))
const pulse=(t:number,a:number,b:number,c:number,d:number)=>ramp(t,a,b)*(1-ramp(t,c,d))
function opening(c:Motor,index:number){
  const m=c.mount!,seat=m.seats[index],door=m.doors[seat.door!]
  const [x,,z]=door.hinge,[,gy,gz]=door.handle
  const side=Math.sign(x)
  // On the delivery truck two places share the single right door. The cab
  // step is in front of the wheel, so the high route must lead with a foot.
  const high=seat.feet[0][1]>.55
  const rear=!high&&seat.hip[2]<m.seats[0].hip[2]-.48
  // Fallback surfaces measured on the parcel cab: the first chassis tread
  // is 219 mm below the heel and the ceiling lip is 20 mm inside the hinge.
  const rail:Vec=door.rail??[x-side*.02,seat.eye[1]+.247,seat.hip[2]+.125]
  const inner:Vec=door.inner??[x-side*.121,gy-.09,z-.326*(z-gz)]
  const sill:Vec=door.sill??[x,seat.feet[0][1]-.007,seat.hip[2]+.125]
  const step:Vec=[x+side*.027,sill[1]-.212,z-.193]
  return {seat,door,side,high,rear,rail,inner,sill,step}
}
export function saloon(c:Motor,a:Person,t:number,index:number,start:P,landing:P,arrivalAngle:number,reverse:boolean,keepOpen=false):void{
  boardThrough(c,a,t,index,start,landing,arrivalAngle,reverse,opening(c,index),keepOpen)
}

export function saloonSupports(a:Person,c:Motor,index:number,t:number,landing:P,reverse=false,keepOpen=false):Partial<PoseFrame>{
  const {seat,door,side,high,rear,rail,sill,inner,step}=opening(c,index)
  const result:Partial<PoseFrame>={transfer:t,rear,passenger:index!==0,side}
  const bank=smooth((t-.48)/.33)
  const inverse=new Quaternion().setFromEuler(new Euler(c.pitch*bank,a.yaw,c.roll*bank,'YXZ')).invert()
  const rel=(p:P):Vec=>new Vector3(p.x-a.x,p.y-a.y,p.z-a.z).applyQuaternion(inverse).toArray()
  const hinge=new Vector3(...door.hinge),axis=new Vector3(...door.axis).normalize()
  const angle=door.angle*aperture(t,keepOpen)
  function moving(p:Vec,dx:number,dy:number,dz:number){
    const q=new Vector3(p[0]+dx*side,p[1]+dy,p[2]+dz)
    q.sub(hinge).applyAxisAngle(axis,angle).add(hinge)
    return rel(c.at(q.x,q.y,q.z))
  }
  const handle=keepOpen?0:pulse(t,.242,.332,.413,.486)
  const brace=pulse(t,high?.564:.51,high?.694:.662,.705,.846)
  const drop=pulse(t,.701,.752,.777,.838)
  result.reach=handle>brace?moving(door.handle,.044,.06,-.062):
    rel(c.at(rail[0]+side*.019,rail[1]-.056-.067*drop,rail[2]))
  result.reachWeight=Math.max(handle,brace)
  result.reachYaw=c.yaw-a.yaw+(handle>brace?angle:0)
  result.close=moving(inner,-.054,high?.081:.063,-.067)
  result.closeWeight=pulse(t,.564,.701,.888,.985)
  result.closeYaw=c.yaw-a.yaw+angle+side*(rear?.51:.62)
  const target=seated(c,index)
  const ankle=(i:number)=>rel(stagedFoot(c,index,t,landing,i,seat,sill,high?step:undefined))
  result.mountPlant=ramp(t,.231,.275)
  result.mountFeet=[ankle(0),ankle(1)]
  if(reverse)stepAway(result,a,c,index,side,t,landing,keepOpen)
  if(target.mountHands){
    result.wheel=rel(c.at(...c.mount!.steering.pivot))
    result.mountHands=target.mountHands
    result.mountHold=ramp(t,.881,.999)
  }
  return result
}
