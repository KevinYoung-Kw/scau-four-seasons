// SPDX-License-Identifier: MIT
import {Bone,Quaternion,Vector3} from 'three'
import {limit} from './jolt'
import type {Dimensions} from './locomotion'

type Turns=Record<string,Quaternion>
const right=new Vector3(1,0,0)
const project=(v:Vector3,n:Vector3)=>v.addScaledVector(n,-v.dot(n))
const pi=Math.PI
// Jolt's twist axis is +X. The local frame for this constraint has +X
// along the hip-to-ankle line. Rotate BOTH links around it: the ankle and
// boot retain their position even when the knee pole hits a limit.
// Limits are authored for this rig's actions, not physiological constants.
export function joints(bones:Record<string,Bone>,body:Dimensions){
 const axis=new Vector3(),pole=new Vector3(),sagittal=new Vector3(),cross=new Vector3()
 const q=new Quaternion(),r=new Quaternion()
 const legs=['left','right'].map((side,i)=>({
   side:i?-1:1,hip:side+'UpperLeg',knee:side+'LowerLeg',
   first:bones[side+'LowerLeg'].position.clone(),second:bones[side+'Foot'].position.clone()
 }))
 const ratio=Math.min(.32,body.hips/body.legs)
 const neckAxis=new Quaternion().setFromUnitVectors(right,neck()),inverseNeck=neckAxis.clone().invert()
 const stats={evaluated:0,limited:0}
 return {stats,guide(turn:Turns,hanging:boolean,vault:boolean){
   for(const leg of legs){
     const a=turn[leg.hip],b=turn[leg.knee]
     pole.copy(leg.first).applyQuaternion(a)
     axis.copy(leg.second).applyQuaternion(b).add(pole)
     const extent=axis.length()
     if(extent<.02)continue
     axis.multiplyScalar(1/extent)
     const width=axis.x*leg.side
     // A very high step brings the shank behind the thigh. Interpolate
     // towards up when the sagittal vector is nearly parallel to the shin.
     sagittal.set(leg.side*(.07+.19*width),Math.max(0,axis.z),Math.max(.18,-axis.y))
     project(sagittal,axis)
     project(pole,axis)
     if(pole.lengthSq()<.00016||sagittal.lengthSq()<.01)continue
     const angle=Math.atan2(axis.dot(cross.crossVectors(sagittal,pole)),sagittal.dot(pole))
     const inward=.38+ratio,outward=(hanging?.41:vault?.71:.61)+ratio
     q.setFromAxisAngle(right,angle)
     stats.evaluated++
     if(!limit(q,leg.side>0?-outward:-inward,leg.side>0?inward:outward,pi,pi))continue
     stats.limited++
     const change=2*Math.atan2(q.x,q.w)-angle
     r.setFromAxisAngle(axis,change)
     a.premultiply(r);b.premultiply(r)
   }
   // Project head orientation relative to the animated neck. Limit local
   // pitch/roll via a cone and twist around its measured neck axis.
   q.copy(turn.neck).invert().multiply(turn.head)
   const t=neckAxis
   q.premultiply(inverseNeck).multiply(t)
   stats.evaluated++
   if(limit(q,-1.09,1.09,.67,.72)){
     turn.head.copy(turn.neck).multiply(t).multiply(q).multiply(inverseNeck)
     stats.limited++
   }
 }}
 function neck(){return bones.head.position.clone().normalize()}
}
