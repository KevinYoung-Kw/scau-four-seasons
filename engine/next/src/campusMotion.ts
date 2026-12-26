// SPDX-License-Identifier: MIT
// One student, one skeleton. The campus stride owns ordinary movement.
// Contacts (a held rail, seat, crouch or gesture) own the same bones while
// they are active. Only a change of ownership needs a short pose correction.
import {Group,Quaternion,Vector3} from 'three'
import {animateAvatar,type AvatarFrame} from '../../src/view/avatar'
import type {FootSurface} from '../../src/view/avatar/ground'
import type {campusSkin} from './body'
import {clamp,delta,type Ground} from './ground'
import {helmetBike,ridingFrame} from './fleet/helmet'
import type {Game} from './sim'

type Skin=ReturnType<typeof campusSkin>

// Both controllers write sibling bones in body space. Interpolating an
// elbow and wrist independently can shorten the sleeve by several cm.
// Preserve the hand/sole target, solve the hinge on the intersection of
// the two segment spheres and transport each link's original twist.
function links(skin:Skin){
 const {rig}=skin.human
 const limbs=(['L','R'] as const).flatMap(k=>[
   {top:rig[`arm${k}`],mid:rig[`sleeve${k}`],end:rig[`hand${k}`],seam:rig[`elbow${k}`]},
   {top:rig[`thigh${k}`],mid:rig[`shin${k}`],end:rig[`foot${k}`],seam:rig[`knee${k}`]}
 ]).map(l=>({...l,a:0,b:0,u:0,v:0,pole:new Vector3()}))
 const axis=new Vector3(),bend=new Vector3(),before=new Vector3(),after=new Vector3()
 const upper=new Quaternion(),lower=new Quaternion()
 return {
   save(){
     for(const l of limbs){
       l.a=l.top.position.distanceTo(l.mid.position);l.b=l.mid.position.distanceTo(l.end.position)
       l.pole.subVectors(l.mid.position,l.top.position)
     }
   },
   measure(begin:boolean){
     for(const l of limbs){
       l.u=l.top.position.distanceTo(l.mid.position);l.v=l.mid.position.distanceTo(l.end.position)
       if(begin){l.a-=l.u;l.b-=l.v}
     }
   },
   solve(fade:number){
     for(const {top,mid,end,seam,a,b,u,v,pole} of limbs){
       const base=top.position,hinge=mid.position,target=end.position
       const d=axis.subVectors(target,base).length()
       const first=u+a*fade,second=v+b*fade
       if(d<.001||first<.01||second<.01)continue
       axis.divideScalar(d)
       const along=clamp((d*d+first*first-second*second)/(2*d),-first,first)
       const height=Math.sqrt(Math.max(0,first*first-along*along))
       bend.subVectors(hinge,base).addScaledVector(axis,-bend.dot(axis))
       if(bend.lengthSq()<1e-6)bend.copy(pole).addScaledVector(axis,-pole.dot(axis))
       if(bend.lengthSq()<1e-8)continue
       before.copy(hinge)
       pole.copy(bend).normalize()
       hinge.copy(base).addScaledVector(axis,along).addScaledVector(pole,height)
       seam.position.copy(hinge)
       upper.setFromUnitVectors(bend.subVectors(before,base).normalize(),after.subVectors(hinge,base).normalize())
       lower.setFromUnitVectors(bend.subVectors(target,before).normalize(),after.subVectors(target,hinge).normalize())
       top.quaternion.premultiply(upper);mid.quaternion.premultiply(lower)
       seam.quaternion.premultiply(upper.slerp(lower,.5))
     }
   }
 }
}

function correction(skin:Skin){
 const limbs=links(skin)
 const list=Object.values(skin.human.rig).map(j=>({
   j,p:new Vector3(),q:new Quaternion(),scale:new Vector3()
 }))
 const identity=new Quaternion(),rotation=new Quaternion()
 let duration=0,left=0
 return {
   save(t:number){
     duration=left=t;limbs.save()
     for(const {j,p,q,scale} of list){
       p.copy(j.position);q.copy(j.quaternion);scale.copy(j.scale)
     }
   },
   apply(begin:boolean,dt:number){
     if(!left)return
     left=Math.max(0,left-dt)
     if(!left)return
     limbs.measure(begin)
     const u=left/duration,fade=u*u*(3-2*u)
     for(const {j,p,q,scale} of list){
       if(begin){
         p.sub(j.position);scale.sub(j.scale)
         q.multiply(rotation.copy(j.quaternion).invert())
       }
       j.position.addScaledVector(p,fade)
       j.scale.addScaledVector(scale,fade)
       j.quaternion.premultiply(rotation.slerpQuaternions(identity,q,fade))
     }
     limbs.solve(fade)
   },
   reset(){left=0}
 }
}

export function campusMotion(anchor:Group,skin:Skin,g:Ground){
 // Use the carrier's road bank and world position. The child skin's
 // constant half-turn is not a slope and must never tip the rider's head.
 const frame=new Group(),avatar=animateAvatar(skin.human,frame)
 const size=skin.human.root.scale.x
 // A borrowed helmet keeps its physical size on the saddle and in the hands.
 skin.human.rig.helmet.scale.setScalar(1/size)
 const splice=correction(skin),scooter=ridingFrame()
 let changing=false,elapsedStep=0
 // The atelier owns manual matrices for narrow frames. Commit the
 // blended pose before that pass, once for either controller.
 skin.fitting.before=()=>splice.apply(changing,elapsedStep)
 const motion={x:0,z:0,yaw:0,reset:true}
 let x=0,y=0,z=0,heading=0,cos=1,sin=0,previous:number|undefined
 let native:boolean|undefined
 // Native joints face -Z. The simulation origin is at the soles and
 // faces +Z. Convert the actual displacement, including collision slides.
 const ground:FootSurface={rise:0,motion,height:(u,v)=>{
   const floor=g.floor(x+size*(cos*u+sin*v),z+size*(cos*v-sin*u),y+.283,.68)
   return isFinite(floor)?clamp((floor-y)/size,-.23,.26):undefined
 }}
 function draw(s:Game,dt:number,contacts:()=>void){
   const a=s.p
   const riding=s.onBoard&&helmetBike(s.mount)
   const approaching=s.hinged&&!s.ride&&!!s.trip&&s.trip.progress<.174
   // Let the campus controller complete its pair of braking steps, then
   // return to the quieter fitted idle shared with crouching and gestures.
   const walking=a.stride.mode!=='idle'&&a.stride.mode!=='air'
   const use=riding||approaching||walking&&!s.onBoard&&!s.shutting&&!a.seat&&!a.sit&&!a.climb&&a.grounded&&!a.kick&&!a.carry&&
      !a.prepare&&(a.runout||!a.landing&&!a.air)&&!a.departure&&!a.falling&&!a.low&&!a.crouch&&!a.wave
   const wearHelmet=!!a.helmet&&(!s.onBoard||!!s.trip?.scooter?.equipped)
   const elapsed=previous===undefined?0:s.time-previous
   const reset=previous===undefined||elapsed<0||elapsed>.24||Math.hypot(x-a.x,y-a.y,z-a.z)>.72
   const change=!reset&&use!==native
   const step=reset?Math.min(.05,dt):clamp(elapsed,0,.08)
   if(reset)splice.reset()
   else if(change)splice.save(a.runout&&use?.148:a.climb?.phase==='hang'?.062:a.prepare||a.climb ? .115 : .176)
   changing=change;elapsedStep=step
   previous=s.time
   const dx=a.x-x,dz=a.z-z,angle=a.yaw+Math.PI
   ground.rise=reset||change?0:(a.y-y)/size
   x=a.x;y=a.y;z=a.z
   cos=Math.cos(angle);sin=Math.sin(angle)
   motion.yaw=delta(angle-heading);heading=angle
   motion.reset=change||reset||Math.abs(motion.yaw)>.72
   motion.x=(cos*dx-sin*dz)/size
   motion.z=(sin*dx+cos*dz)/size
   if(use){
     if(change||reset&&native!==undefined)avatar.resumeStride()
     const measured=!motion.reset&&elapsed>1e-5
     const free:AvatarFrame={
       action:'free',wearHelmet,time:s.time,dt:step,yaw:angle,turnRate:s.trip&&step?motion.yaw/step:a.turn,looking:s.trip?0:a.look,
       speed:measured?-motion.z/elapsed:-(sin*a.vx+cos*a.vz)/size,
       strafe:measured?motion.x/elapsed:(cos*a.vx-sin*a.vz)/size,
       ground,grounded:a.grounded,vertical:a.vy,
       stridePhase:(a.stride.phase+a.stride.contactShift)%1,
       pitch:0,charge:0,release:0,steer:0,carry:null,ride:null,held:null
     }
     if(riding)scooter(s,anchor,size,free)
     frame.position.copy(anchor.position).divideScalar(size)
     frame.rotation.set(-anchor.rotation.x,angle,-anchor.rotation.z,'YXZ')
     avatar.update(free)
   }else{
     skin.human.rig.helmet.visible=wearHelmet
     skin.human.rig.helmet.userData.inHand=false
     contacts()
   }
   if(wearHelmet){
     const {head,helmet}=skin.human.rig
     helmet.position.copy(head.position);helmet.quaternion.copy(head.quaternion)
     helmet.visible=true
   }
   native=use
   return use
 }
 return {draw,avatar}
}
