// SPDX-License-Identifier: MIT
// Calibrate the action clips against the receiving control skeleton. Work
// in the same character-relative frame as the two-bone foot solver. All
// positions are metres. The approach to a seat or grip owns its own pose.
import {type AnimationClip,Bone,Euler,Quaternion,Vector3} from 'three'
import {clamp} from './ground'
import type {PoseFrame} from './pose'

const ease=(v:number,l:number,h:number)=>{
 const t=clamp((v-l)/(h-l))
 return t*t*(3-2*t)
}
export const greeting=(wave:number)=>ease(wave,.009,.221)*(1-ease(wave,.684,.965))
type Turns=Record<string,Quaternion>
export function posture(bones:Record<string,Bone>,turn:Turns,wave:AnimationClip){
 const euler=new Euler(0,0,0,'YXZ')
 const q=new Quaternion(),base=new Quaternion(),bend=new Quaternion()
 const v=new Vector3(),w=new Vector3()
 const arm=['left','right'].map((s,i)=>({
   s,side:i?-1:1,upper:turn[s+'UpperArm'],fore:turn[s+'LowerArm'],palm:turn[s+'Hand'],
   humerus:bones[s+'LowerArm'].position.clone().normalize(),
   radius:bones[s+'Hand'].position.clone().normalize()
 }))
 // The source has seven very fast beats. Sample two and a half of
 // the original wrist accents across the time the arm stays lifted.
 const wrist=new Quaternion()
 const beatTrack=wave?.tracks.find(t=>t.name==='rightLowerArm.quaternion')
 function accent(t:number,radius:Vector3){
   if(!beatTrack||beatTrack.times.length<2)return 0
   const frame=(.177+.197*clamp((t-.199)/.517))*(beatTrack.times.length-1)
   const i=Math.floor(frame)
   q.fromArray(beatTrack.values,4*i).slerp(base.fromArray(beatTrack.values,4*i+4),frame-i)
   return clamp(w.copy(radius).applyQuaternion(q).x*4.58+.058,-1,1)
 }
 const pose=(name:string,x:number,y:number,z:number,t:number)=>{
   turn[name].slerp(q.setFromEuler(euler.set(x,y,z,'YXZ')),t)
 }
 function aim(link:Quaternion,rest:Vector3,x:number,y:number,z:number,weight:number,pitch=0){
   // Specify the long axis and its twist separately. Near a lifted
   // wrist the shortest rotation from a hanging bind pose flips sign.
   base.setFromEuler(euler.set(pitch,0,0))
   v.copy(rest).applyQuaternion(base)
   q.setFromUnitVectors(v,w.set(x,y,z).normalize()).multiply(base)
   link.slerp(q,weight)
 }
 return (root:Vector3,f:PoseFrame,weight:number,move:number,phase:number)=>{
   const low=clamp(f.crouch)
   const crouch=clamp(weight)*ease(low,.011,.41)
   if(crouch>0){
     // The capture bends over a prop. Lower the pelvis between the feet
     // before the support pass instead of leaving the knees nearly straight.
     // Preserve lateral weight shift, with room for the trailing heel.
     const beat=Math.cos((phase+.022)*Math.PI*2)
     const moving=move*low
     const y=.812-.319*low+(.054-.015*beat*beat)*moving
     const z=-.089-.119*low+.040*moving
     root.y+=(y-root.y)*crouch*.96
     root.z+=(z-root.z)*crouch*.95
     root.x+=((.009+.019*beat*move)*low-root.x)*crouch*.67
     const lean=.035+.396*low+.079*moving+.054*Math.sin(Math.PI*low)
     const twist=.081*low-.11*beat*moving
     pose('hips',.154*low,-twist*.46,0,crouch*.82)
     pose('spine',lean*.86,twist*.48,0,crouch*.96)
     pose('chest',lean,twist,.024*low,crouch*.95)
     pose('upperChest',lean+.014,twist,.027*low,crouch*.95)
     pose('neck',lean*.48,twist*.54,.014*low,crouch*.85)
     pose('head',.064*low,twist*.11,0,crouch*.87)
     // Humeri fall either side of the rib cage. Forearms counterbalance
     // the rearward hip shift, with different heights for the two wrists.
     for(const {s,side,upper,fore,humerus,radius} of arm){
       const k=low*crouch*(1-f.carry)*(side<0?1-greeting(f.wave):1)
       const swing=side*(.67*(1-move)+beat*move)
       pose(s+'Shoulder',.17,.093*side,.04*side,k*.79)
       aim(upper,humerus,side*.049,-.216,.025+.043*swing,k*.94)
       aim(fore,radius,-side*.043,-.014+.042*swing+.016*move,.188+.016*swing,k*.96)
       pose(s+'Hand',-1.13-.14*swing,-side*.21,-side*.095,k*.97)
     }
   }
   const hello=greeting(f.wave)*clamp(weight)*(1-f.carry)
   if(hello>0){
     // Keep the timing of the wave, including its out-and-back accent.
     // The elbow leads in front of the ribs; the open palm faces out.
     const {fore,upper,palm,humerus,radius}=arm[1]
     const swing=accent(f.wave,radius)
     const t=hello*.96
     aim(upper,humerus,-.153-.011*swing,-.111+.015*swing,.176,t)
     wrist.copy(fore).invert().multiply(palm)
     aim(fore,radius,-.028+.083*swing,.188,.064,t,-2.66)
     base.copy(q).invert()
     // In bind space +X is the inward pad normal and -Y is fingertip
     // direction. Rotate the normal forward, then wave about the wrist.
     q.setFromEuler(euler.set(0,Math.PI/2,Math.PI,'YXZ'))
     q.premultiply(bend.setFromEuler(euler.set(.086,.085*swing,-.066-.446*swing,'ZXY')))
     // Blend the wrist in forearm space so the hand follows the elbow
     // through the raise, including the transition through vertical.
     wrist.slerp(base.multiply(q),hello)
     palm.multiplyQuaternions(fore,wrist)
   }
 }
}
