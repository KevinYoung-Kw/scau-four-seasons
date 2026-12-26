// SPDX-License-Identifier: MIT
// Share the campus approach, side-step, helmet and mount clocks. The new
// motor still owns road contact, steering and the collision-checked exit.
import {Euler,Group,Mesh,MeshStandardMaterial,Quaternion,Vector3} from 'three'
import {HZ,type Transition} from '../../../src/kernel/protocol'
import {transferSample,transferDuration} from '../../../src/systems/transfer'
import type {AvatarFrame} from '../../../src/view/avatar'
import {accessories} from '../../../src/view/avatar/model'
import {clamp,delta,dist,type P} from '../ground'
import type {Game} from '../sim'
import type {Mount,Vec} from './schema'
import {steeringAngle} from './render'

export const helmetBike=(m?:Mount)=>m?.id==='blue'||m?.id==='yellow'
const coords=(p:P):Vec=>[p.x,p.y,p.z]
const centre=(m:Mount)=>new Vector3(0,m.id==='blue'?.789824:.727671,m.id==='blue'?-.1892845:-.1821715)

export function mountHelmet(root:Group,m:Mount){
 const {helmet}=accessories()
 const vertices=helmet.getAttribute('position')
 for(let i=0;i<vertices.count;i++)if(vertices.getY(i)<-.011)vertices.setY(i,-.011)
 const h=new Mesh(helmet,new MeshStandardMaterial({vertexColors:true,roughness:.7}))
 h.name='SaddleHelmet';h.castShadow=true
 h.position.copy(centre(m));h.rotation.y=Math.PI;h.scale.set(.875,.90,.90)
 root.add(h)
 return (s:Game)=>{
   const transfer=s.trip?.scooter&&scooterSample(s)
   h.visible=!s.p.helmet&&(transfer?!transfer.engaged:!s.ride)
 }
}

export function scooterClock(s:Game,changeSide=false){
 const f=s.trip!,reverse=s.ride
 const angle=delta(s.car.yaw-f.angle)
 const kind=reverse?'dismount':'mount'
 // Latch the departure decision. Braking during a rolling departure or
 // reversing it must not turn into a helmet hand-off half-way through.
 const rolling=reverse&&Math.abs(s.car.speed)>.65?s.car.speed:undefined
 const equipped=!reverse&&!!s.p.helmet
 const duration=transferDuration(kind,dist(f.start,f.end),angle,angle,{rolling,equipped})
 // At a standstill, plant the other shoe before unloading the first.
 // Reserve two short steps. A rolling exit has both shoes on the deck.
 const swap=changeSide&&rolling===undefined?Math.round(.51*HZ):0
 return {duration:duration+swap,swap,rolling,equipped}
}
export function scooterSample(s:Game){
 const f=s.trip!,c=s.car,clock=f.scooter!
 const t:Transition={
   id:c.mount!.id,host:s.vehicleId??c.mount!.id,kind:s.ride?'dismount':'mount',
   side:-s.side,walk:coords(s.ride?f.end:f.start),via:coords(f.end),dock:coords(c),
   yaw:c.yaw+Math.PI,initialYaw:f.angle+Math.PI,initialPitch:0,
   index:0,cause:0,reversing:s.ride===f.enter,...clock,duration:clock.duration-clock.swap
 }
 const progress=f.progress*clock.duration/t.duration
 const swap=clock.swap&&progress>1?clamp((1-f.progress)*clock.duration/clock.swap):undefined
 const pose=transferSample(t,Math.min(1,progress))
 if(!clock.equipped&&clock.rolling===undefined&&pose.gear<.55){
   // Pivot once towards the helmet. Routing through the forward bearing
   // can send a rider who faces away through a 210 degree spin. On exit
   // stay beside the saddle until the hands have released the rim.
   const ease=(u:number)=>u*u*(3-2*u)
   const facing=Math.atan2(c.x-f.end.x-.234*Math.sin(c.yaw),c.z-f.end.z-.234*Math.cos(c.yaw))
   const blend=s.ride?1:ease(clamp((pose.align+pose.gear*.82)/1.11))
   pose.body=f.angle+Math.PI+delta(facing-f.angle)*blend
 }
 return {...pose,t,swap,engaged:pose.stage>0||!clock.equipped&&pose.gear>0}
}

export function placeScooter(s:Game){
 const a=s.p,{p,body,dock,engaged}=scooterSample(s)
 a.speed=engaged?0:Math.hypot(p[0]-a.x,p[2]-a.z)*60
 a.travel+=a.speed/60
 a.place({x:p[0],y:p[1],z:p[2]})
 a.sit=dock
 a.yaw+=delta(body-Math.PI-a.yaw)
}

const halfTurn=new Quaternion(0,1,0,0)
export function ridingFrame(){
 const angles=new Euler(),inv=new Quaternion(),q=new Quaternion(),axis=new Vector3(),pivot=new Vector3(),v=new Vector3()
 let last=0,filtered=0
 return (s:Game,anchor:Group,size:number,f:AvatarFrame)=>{
   const c=s.car,m=c.mount!,st=m.steering,seat=m.seats[0]
   const t=s.trip?scooterSample(s):undefined
   if(t&&!t.engaged){
     last=filtered=0
     f.stridePhase=undefined
     return
   }
   const contact=t?.dock??1
   inv.copy(anchor.quaternion).multiply(halfTurn).invert()
   const local=(p:P):Vec=>v.set(p.x,p.y,p.z).sub(anchor.position).applyQuaternion(inv).divideScalar(size).toArray()
   const point=(p:Vec):Vec=>local(c.at(...p))
   axis.fromArray(st.axis).normalize()
   pivot.fromArray(st.pivot)
   const grip=(p:Vec)=>{
     v.fromArray(p).sub(pivot).applyAxisAngle(axis,steeringAngle(m,c.steer)).add(pivot)
     return local(c.at(v.x,v.y,v.z))
   }
   const hat=centre(m)
   // The helmet bone is below the shell centre. The model's mesh offset
   // is [0, .028, -.009] in the campus (-Z-forward) body.
   const helmet=local(c.at(0,hat.y-.028,hat.z-.009))
   q.setFromEuler(angles.set(c.pitch,c.yaw,c.roll,'YXZ'))
   q.multiply(halfTurn).premultiply(inv)
   // The shell is longer front to back than across the ears. Its visor
   // passes the inside hand during the quarter turn off the saddle.
   const gear=t?.gear??1
   const width=(side:number)=>{
     const early=clamp((.48-gear)/.18)
     const across=clamp((.556-gear)/.064)
     const brim=side===s.side?.027*clamp((gear-.26)/.145)*across:0
     return .187+.012*early+brim
   }
   const support=s.p.support
   const acceleration=Math.max(-8,Math.min(5,(c.speed-last)/Math.max(.001,f.dt)))
   filtered+=(acceleration-filtered)*(1-Math.exp(-8*f.dt))
   last=c.speed
   f.action='ride';f.ground=undefined;f.stridePhase=undefined
   f.contact=contact;f.side=-s.side;f.still=support*support*(3-2*support)
   f.acceleration=filtered;f.looking=0;f.speed=c.speed;f.strafe=0;f.steer=c.steer
   f.transfer=t?{via:local(s.trip!.end),dock:local(c),stage:t.stage,gear:t.gear,
     equipped:t.t.equipped,rolling:t.t.rolling}:undefined
   let otherStill:number|undefined
   if(t?.swap!==undefined){
     const smooth=(x:number)=>clamp(x)**2*(3-2*clamp(x))
     otherStill=f.still*(1-smooth((t.swap-.54)/.46))
     f.still*=smooth(t.swap/.46)
   }
   f.ride={otherStill,
     seat:[-seat.hip[0]/size,seat.hip[1]/size-.108,-seat.hip[2]/size+.008],
     hat:{p:helmet,q:q.toArray(),palm:[width(1),width(-1)]},brake:c.brake,air:c.grounded===0?3:0,
     leftGrip:grip(st.grips[0]),rightGrip:grip(st.grips[1]),
     leftRest:point(seat.feet[0]),rightRest:point(seat.feet[1])
   }
 }
}
