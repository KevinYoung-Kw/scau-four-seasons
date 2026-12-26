// SPDX-License-Identifier: MIT
import {Euler,Group,Mesh,MeshStandardMaterial,Quaternion,Vector3} from 'three'
import {accessories} from '../../../src/view/avatar/model'
import {clamp,delta,dist,local,type P} from '../ground'
import {ankleY,type PoseFrame} from '../pose'
import type {Motor} from '../drive'
import type {Person} from '../sim'
import {saddle,saddleSupports} from './saddle'
import type {Mount,Vec} from './schema'

const ramp=(t:number,l:number,h:number)=>{
 const f=clamp((t-l)/(h-l))
 return f*f*(3-2*f)
}
const mix=(a:number,b:number,u:number)=>a+(b-a)*u
export const helmetBike=(m:Mount)=>m.id==='blue'||m.id==='yellow'
// A rolling departure leaves the helmet in its basket. Keep that
// decision through braking, an interruption, and any subsequent remount.
export const inBasket=new WeakSet<Motor>()
const handoff=.685
const ridePhase=(t:number)=>.26+.74*clamp((t-handoff)/(1-handoff))
const entrySide=(c:Motor,p:P)=>Math.sign(local(c,c.yaw,p).x)||1

// The original campus origin is -Z forward. Parking.rebase includes the
// axle offset. The folded shell sits at seat + [0,.014,-.055] before that
// conversion. The second socket is the contact of the convex shell with
// the actual basket, expressed in the unsteered fork's reference frame.
export function helmetPose(m:Mount,t:number,steer:number){
 const blue=m.id==='blue'
 const seat=new Vector3(0,blue?.789824:.727671,blue?-.1892845:-.1821715)
 const pin=new Vector3(...m.steering.pivot)
 const fork=new Quaternion().setFromAxisAngle(new Vector3(...m.steering.axis).normalize(),steer)
 const basket=new Vector3(...(blue?[0,.524,.607]:[0,.781,.542]))
 const pitch=blue?.207:-.069
 // Raise above the dashboard before crossing the handlebar. The final
 // approach bends back under the projecting headlight of the blue bike.
 const drop=ramp(t,.419,.535)
 const lifted=ramp(t,.228,.345)
 const forward=ramp(t,.289,.454)
 const pos=seat.clone()
 pos.y=mix(seat.y,blue?1.197:1.07,lifted)
 pos.y=mix(pos.y,basket.y,drop)
 pos.z=mix(seat.z,blue?.678:.567,forward)
 pos.z=mix(pos.z,basket.z,ramp(t,.488,.529))
 const q=new Quaternion().setFromEuler(new Euler(pitch*ramp(t,.336,.439),Math.PI,0,'YXZ'))
 const axis=new Quaternion().slerp(fork,forward)
 pos.sub(pin).applyQuaternion(axis).add(pin)
 q.premultiply(axis)
 return {pos,q}
}

export function mountHelmet(root:Group,m:Mount){
 const {helmet}=accessories()
 const p=helmet.getAttribute('position')
 // The parked and carried helmets both keep the strap folded, as in
 // avatar/human.saddleHelmet. These vertices belong only to this vehicle.
 for(let i=0;i<p.count;i++)if(p.getY(i)<-.011)p.setY(i,-.011)
 const h=new Mesh(helmet,new MeshStandardMaterial({vertexColors:true,roughness:.7}))
 h.scale.set(.875,.90,.90)
 h.name='SaddleHelmet';h.castShadow=true
 root.add(h)
 let progress=-1,turn=NaN
 const update=(t:number,steer:number)=>{
   const phase=t<.228?0:t>.535?1:t
   if(progress===phase&&steer===turn)return
   progress=phase;turn=steer
   const pose=helmetPose(m,t,steer)
   h.position.copy(pose.pos);h.quaternion.copy(pose.q)
 }
 update(0,0)
 return update
}

export function helmetRoute(c:Motor,a:Person,t:number,start:P,end:P,angle:number,reverse:boolean){
 const before=a.point(),travel=a.travel
 saddle(c,a,ridePhase(t),0,start,end,angle,reverse)
 if(t>=handoff)return
 const sign=entrySide(c,end),source=reverse?end:start
 // Two forward steps beside the scooter, place the shell, two steps back.
 // Leave space for the near brake lever while lowering the shoulder.
 const toward=ramp(t,.273,.47)
 const pick=c.at(sign*.484,0,-.126)
 const store=c.at(sign*.542,0,c.mount!.id==='blue'?.635:.448)
 const dest=a.point()
 const via={x:mix(pick.x,store.x,toward),y:end.y,z:mix(pick.z,store.z,toward)}
 const u=ramp(t,0,.15),v=ramp(t,.552,handoff)
 const blend=(k:keyof P)=>mix(mix(source[k],via[k],u),dest[k],v)
 const direction=Math.atan2(pick.x-source.x,pick.z-source.z)
 const face=dist(pick,source)<.145?angle:direction
 const walk=angle+delta(face-angle)*ramp(t,0,.048)
 const turn=c.yaw-sign*(.77-.36*toward)
 const look=walk+delta(turn-walk)*ramp(t,.077,.171)
 a.yaw=look+delta(a.yaw-look)*v
 const around=c.mount!.id==='blue'?sign*(.053*ramp(t,.415,.465)*(1-ramp(t,.476,.512))+
   .122*ramp(t,.545,.6)*(1-ramp(t,.61,.665))):0
 a.place({x:blend('x')+around*Math.cos(c.yaw),y:blend('y'),z:blend('z')-around*Math.sin(c.yaw)})
 a.speed=Math.min(2.8,dist(a,before)*60)
 a.travel=travel+a.speed/60
}

export function helmetSupports(a:Person,c:Motor,t:number,end:P):Partial<PoseFrame>{
 const out=saddleSupports(a,c,0,ridePhase(t),end)
 if(t>=handoff)return out
 const m=c.mount!,sign=entrySide(c,end),blue=m.id==='blue'
 const {pos,q}=helmetPose(m,t,c.steer)
 const rel=(p:P):Vec=>{
   const xz=local(a,a.yaw,p)
   return [xz.x,p.y-a.y,xz.z]
 }
 const finish=ramp(t,.58,handoff)
 const toward=ramp(t,.321,.47)
 const grasp=ramp(t,.132,.224)*(1-ramp(t,.538,.614))
 const lift=ramp(t,.215,.321),down=ramp(t,.42,.527)
 const bend=(.21*ramp(t,.112,.209)*(1-lift)+(blue?.64:.28)*down*(1-ramp(t,.533,.605)))
 out.crouch=bend
 out.speed=t<.135?a.speed:0
 out.transfer=.31*ramp(t,0,.167)
 out.mountPlant=ramp(t,.098,.153)
 out.mountHold=ramp(t,.108,.165)
 out.bars=true
 const settle=ramp(t,.394,.479)
 // Slide the carrying hand up the curved wall before the rim catches it.
 const target=new Vector3(-sign*(.216-.031*toward-.019*settle+.005*Math.sin(Math.PI*settle)),.138+(blue?.092:.07)*settle,0).applyQuaternion(q).add(pos)
 const wrist=rel(c.at(target.x,target.y,target.z))
 for(const i of [0,1]){
   const s=i?-1:1,inner=s!==sign
   const travel=inner?ramp(t,.26,.366):ramp(t,.364,.465)
   const back=inner?ramp(t,.54,.623):ramp(t,.617,handoff)
   const z=mix(inner?-.071:-.219,(blue?.635:.448)+(inner?.086:-.065),travel)
   const point=c.at(sign*(.484+.058*travel)+s*.103,0,z)
   point.y=end.y+ankleY+Math.sin(Math.PI*travel)*.074
   const foot=rel(point),hand:Vec=[s*.212,.837-bend*.183,.054]
   for(let j=0;j<3;j++){
     const v=inner?mix(hand[j],wrist[j],grasp):hand[j]
     out.mountHands![i][j]=mix(v,out.mountHands![i][j],finish)
     out.mountFeet![i][j]=mix(foot[j],out.mountFeet![i][j],back)
   }
   out.mountFeet![i][1]+=.085*Math.sin(Math.PI*back)
 }
 return out
}
