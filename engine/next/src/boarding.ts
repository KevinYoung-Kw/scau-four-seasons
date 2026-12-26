// SPDX-License-Identifier: MIT
import {Euler,Quaternion,Vector3} from 'three'
import {rig} from './hardpoints'
import {seatHipY,ankleY} from './pose'
import type {Motor} from './drive'
import {clamp,local,delta,dist,off,type Ground,type P} from './ground'
import type {Person} from './sim'
import type {PoseFrame} from './pose'
type V=[number,number,number]
export const smooth=(x:number)=>clamp(x)**2*(3-2*clamp(x))
const ramp=(x:number,a:number,b:number)=>smooth((x-a)/(b-a))
export const stancePoint=(c:Motor,side:number,rear=false)=>c.at((rear?1.302:1.292)*side,0,rear?-1.319:-.39)
const mix=(x:number,y:number,u:number)=>x+(y-x)*u
const weight=(x:number,a:number,b:number,c:number,d:number)=>ramp(x,a,b)*(1-ramp(x,c,d))
// The approach uses the vehicle's physical handle station, not the eventual
// dismount point. The progress clock slows for distance, steering and steps.
export const aperture=(t:number,keepOpen=false)=>(keepOpen?1:ramp(t,.343,.515))*(1-ramp(t,.78,.955))
export const approachEnd=.235
const planted=.35
export function doorStation(c:Motor,index:number){
 const m=c.mount
 if(!m)return stancePoint(c,index%2?-1:1,index>=2)
 const seat=m.seats[index],d=m.doors[seat.door!]
 const [x,,z]=d.handle
 // The parcel cab is narrower than its load box. Stand outside the
 // complete driving collider so releasing locomotion never ejects a walker.
 const width=Math.max(Math.abs(x)+.325,m.width/2+.238)
 return c.at(Math.sign(x)*width,0,z-(seat.feet[0][1]>.55?.116:.205))
}
// Used only on a walking dismount with the door left open. At .35 the
// inner shoe is loaded and the outer heel has finished its return step.
// Release in the sampled stance instead of snapping to the nominal exit.
// If a kerb or obstacle intrudes, finish the ordinary route to the safe exit.
export function canStepOff(g:Ground,c:Motor,a:Person,t:number){
 if(t>planted||t<approachEnd||!a.grounded||a.sit>0||Math.abs(c.speed)>.4)return false
 const q=local(c,c.yaw,a)
 if(Math.abs(q.x)<(c.mount?c.mount.width/2+.209:1.222))return false
 const y=g.floor(a.x,a.z,a.y+.19,.44)
 return Math.abs(y-a.y)<.055&&g.safe({x:a.x,y,z:a.z})
}
function route(c:Motor,index:number,start:P,end:P,arrival:number,reverse:boolean){
 const from=reverse?end:start,station=doorStation(c,index)
 station.y=end.y
 const side=index===0?1:c.mount?Math.sign(c.mount.seats[index].exit[0]):index%2?-1:1
 const atDoor=c.yaw-side*.51
 const span=dist(from,station)
 const direct=Math.atan2(station.x-from.x,station.z-from.z)+(reverse?Math.PI:0)
 // One short diagonal step should not turn away from the car and
 // turn back at the handle. Use a side step and face the door early.
 const short=1-ramp(span,.89,1.48)
 const directYaw=reverse?(span<.81?arrival:direct):
   direct+short*delta(arrival-direct)
 const align=reverse?0:short*.72
 // Use a small curved lead-in to finish turning on the first real step.
 // Starting the stride directly on a large pivot unloads its planted heel.
 const bias=reverse?0:clamp(.67*delta(arrival-directYaw),-.56,.56)*ramp(span,.38,1.3)
 const face=directYaw+bias
 return {from,station,span,face,atDoor,directYaw,bias,align}
}
export function boardingStep(c:Motor,index:number,t:number,start:P,end:P,angle:number,reverse:boolean,enter:boolean,dt:number,keepOpen=false){
 const {span,face,atDoor,directYaw,bias,align}=route(c,index,start,end,angle,reverse)
 const tall=c.mount&&c.mount.seats[index].feet[0][1]>.55
 const seconds=tall?3.45:2.56
 const long=ramp(span,.54,1.51)
 const marks=[0,.032,.166,.20,approachEnd,.343,.515,.662,.78,.955,1]
 const durations=[
   (reverse?.058:.042)+Math.abs(delta(face-angle))/5.5,
   reverse&&span<.81?.308+span*.78:.094+span*(1+.14*bias*bias)/1.49,
   .06+(1-align)*Math.abs(delta(atDoor-directYaw))/5.1,
   reverse?.214:mix(.155,.45,long),
   keepOpen?.23:seconds*.132,keepOpen?.442:seconds*.20,seconds*.226,seconds*.197,seconds*.187,seconds*.058
 ]
 let elapsed=0,total=0
 for(let i=0;i<durations.length;i++){
   elapsed+=durations[i]*clamp((t-marks[i])/(marks[i+1]-marks[i]))
   total+=durations[i]
 }
 let remaining=clamp(elapsed+(enter?dt:-dt),0,total)
 if(remaining>=total)return 1
 for(let i=0;i<durations.length;i++){
   if(remaining<=durations[i])return mix(marks[i],marks[i+1],remaining/durations[i])
   remaining-=durations[i]
 }
 return 1
}
// Trapezoidal velocity profile. Acceleration and braking take up 18% of
// the walk each. The hips turn into the door only after both heels arrive.
export function walkToDoor(c:Motor,index:number,t:number,start:P,end:P,angle:number,reverse:boolean){
 const {from,station,face,atDoor,directYaw,bias,align}=route(c,index,start,end,angle,reverse)
 const u=clamp((t-.032)/(.166-.032)),edge=.18
 const travel=(u<edge?u*u/(2*edge):u>1-edge?1-edge-(1-u)**2/(2*edge):u-edge/2)/(1-edge)
 // x(t) and z(t) share the same arc. Its derivative gives the facing
 // direction, including the initial gentle acceleration on either foot.
 const slope=Math.tan(bias)
 const lateral=slope*travel*(1-travel)**2*(1+2*travel)
 const tangent=Math.atan(slope*(1-9*travel**2+8*travel**3))
 const turn=angle+delta(face-angle)*ramp(t,0,.032)+tangent-bias+delta(atDoor-directYaw)*mix(ramp(t,.166,.20),ramp(t,.063,.171),align)
 const x=mix(from.x,station.x,travel)+(station.z-from.z)*lateral
 const z=mix(from.z,station.z,travel)-(station.x-from.x)*lateral
 return {point:{x,y:mix(from.y,station.y,travel),z},yaw:turn,station}
}
/** Outside wrist target when pushing a parked door shut. All three
 * coordinates rotate with the actual hinge, including inclined fleet axes.
 * The actor can stand anywhere in reach, independent of the boarding clock.
 */
export function closer(c:Motor,seat:number,openness:number,a:Person):{reach:V,reachYaw:number}{
 const m=c.mount,d=m?m.doors[m.seats[seat].door!]:rig.doors[seat]
 const sign=Math.sign(d.hinge[0])
 const u=clamp(openness)
 const angle=('angle' in d?d.angle:-sign*rig.limits.doorAngle)*u
 const pivot=new Vector3(...d.hinge),axis=new Vector3(...d.axis).normalize()
 const hand=new Vector3(...d.handle)
 hand.x+=sign*.086
 hand.y+=.073
 hand.z-=.004
 hand.sub(pivot).applyAxisAngle(axis,angle).add(pivot)
 const target=c.at(hand.x,hand.y,hand.z)
 const arm=local(a,a.yaw,target)
 return {reach:[arm.x,target.y-a.y,arm.z],reachYaw:delta(c.yaw+angle-a.yaw)}
}
// The release landing is only a short sidestep beyond the door station.
// Keep the inboard foot fixed until the outer shoe has touched down.
// The renderer still samples normal gait for the spine and both arms.
export function stepAway(frame:Partial<PoseFrame>,a:Person,c:Motor,index:number,side:number,t:number,landing:P,keepOpen=false){
 // With no door to pull shut, relax the shoulder and blend the standing
 // pose in during the return step. The measured boot targets and door
 // angles still use physical time. Reversing here retraces the same pose.
 if(keepOpen&&t<.5){
   const u=clamp((t-planted)/(.5-planted))
   frame.transfer=Math.min(t,mix(approachEnd,.5,u*u*(2-u)))
   // The returning boot is still in flight. Drive both the standing
   // pose and the vehicle pose from the very same pair of ankle targets.
   const feet=frame.mountFeet
   if(feet&&t>=approachEnd)frame.sole=i=>{
     const [x,y,z]=feet[i],height=landing.y-a.y
     const clearance=Math.max(0,y-ankleY-height)
     return {x,z,height,clearance,yaw:i?-.054:.054,pitch:0,guide:1,load:1,locked:clearance<.001}
   }
 }
 if(t>.215)return
 const station=doorStation(c,index)
 if(dist(station,landing)>=.81)return
 const startYaw=c.yaw-side*.51
 frame.sole=(i:number)=>{
   const sign=i?-1:1,outer=side===sign
   const swing=1-(outer?ramp(t,.100,.18):ramp(t,.025,.098))
   const u=ramp(swing,.052,.948)
   const x=sign*.081,z=i?-.076:-.14
   const from=off(station,startYaw,x,z),to=off(landing,c.yaw,x,z)
   const point=local(a,a.yaw,{x:mix(from.x,to.x,u),z:mix(from.z,to.z,u)})
   const lift=Math.sin(swing*Math.PI)
   return {x:point.x,z:point.z,height:landing.y-a.y,
     yaw:delta(mix(startYaw,c.yaw,u)-a.yaw)+sign*.054,
     clearance:.071*lift,pitch:.072*lift,guide:1,load:1,locked:lift<.001}
 }
}
// Shoe targets are in vehicle space only after crossing the sill. Before
// lifting, each ankle is fixed under the final walking stance in world space.
// The support shoe takes a short step as the handle passes the body.
export function stagedFoot(c:Motor,index:number,t:number,landing:P,i:number,
  seat:{hip:readonly number[],feet:readonly (readonly number[])[]},sill:readonly number[],step?:V):P{
 const sign=i?-1:1
 const station=doorStation(c,index),side=Math.sign(c.mount?c.mount.seats[index].exit[0]:index%2?-1:1)
 const home=off(station,c.yaw-side*.51,sign*.081,i?-.076:-.14)
 const lead=sign!==side,high=!!step,rear=!high&&index>=2
 const [x,y,z]=seat.feet[i]
 // So7's final contact is the heel, not the centre of the shoe. Match the
 // resting pose's ankle offsets so the planted shoe cannot skate forward
 // and then back as the driver rocks their toe up to the pedals.
 const end=c.mount?c.at(x,y+ankleY,z):c.at(
   seat.hip[0]+sign*(index?.099:.122),.2345+ankleY,
   seat.hip[2]+(rear?.311+.01*sign:index?.498+.013*sign:.505+(sign>0?-.018:.008)))
 const base={...home,y:landing.y+ankleY}
 const along=c.mount?c.mount.doors[c.mount.seats[index].door!].handle[2]:rig.doors[index].handle[2]
 const support=c.at(side*Math.max(1.215,Math.abs(sill[0])+(high?.325:.30)),0,along+(high?.016:.043))
 support.y=landing.y+ankleY
 const stepTo=(a:P,b:P,u:number,h:number):P=>({
   x:mix(a.x,b.x,u),z:mix(a.z,b.z,u),y:mix(a.y,b.y,u)+h*Math.sin(Math.PI*u)})
 const launch=lead?base:stepTo(base,support,ramp(t,planted,.455),.061)
 if(high){
   const point=lead?step:sill
   const over=lead?.582:.692
   const pass=c.at(point[0]+side*.012,point[1]+ankleY+(lead?0:.094),point[2]-(lead?0:.058))
   const u=ramp(t,lead?.45:.562,over)
   const lift=stepTo(launch,pass,u,lead?.23:.096)
   if(lead){
     const guard=.122*Math.sin(Math.PI*u)**2
     lift.x+=side*guard*Math.cos(c.yaw);lift.z-=side*guard*Math.sin(c.yaw)
   }
   // The first boot remains loaded on the low tread until the other
   // one lands just inside the sill. Only then can it climb to the mat.
   if(!lead){
     const ledge=c.at(side*.788,y+ankleY,sill[2]+.051)
     const hold=stepTo(lift,ledge,ramp(t,.692,.743),.017)
     return stepTo(hold,end,ramp(t,.873,.979),.029)
   }
   const v=ramp(t,.733,.911)
   const foot=stepTo(lift,end,ramp(v,.14,1),.064)
   foot.y=mix(lift.y,end.y,ramp(v,0,.26))+.067*Math.sin(Math.PI*v)
   return foot
 }
 // Plant inside first, then transfer weight over that ankle, settle onto
 // the seat and draw in the outside leg. The heel on the mat is a separate
 // support from the final pedal position. The toe never drags over the lip.
 const crossing=lead?.539:.744
 const u=ramp(t,lead?.463:.636,crossing)
 const toeZ=rear?sill[2]+.025:mix(sill[2],z,.29)
 const lip=c.at(sill[0]+side*.017,sill[1]+ankleY+.112,toeZ)
 const lift=stepTo(launch,lip,u,lead?.088:rear?.016:.119)
 // On a rear door, swing the trailing shoe around the knee. Pulling it
 // straight up to the hip inverts the knee plane half way across the lip.
 if(rear&&!lead){
   const arc=.141*side*Math.sin(Math.PI*u**1.7)**2
   lift.x+=arc*Math.cos(c.yaw);lift.z-=arc*Math.sin(c.yaw)
 }
 if(!lead)return stepTo(lift,end,ramp(t,crossing,.836),.061)
 const mat=c.at(side*Math.min(.603,Math.abs(sill[0])-.205),y+ankleY,toeZ+.023)
 const load=stepTo(lift,mat,ramp(t,crossing,.622),.032)
 return stepTo(load,end,ramp(t,.836,.971),.05)
}
type Portal={
  door:{handle:readonly number[],hinge:readonly number[]}
  seat:{hip:readonly number[],yaw?:number}
  side:number,high:boolean,rear:boolean,sill:V,rail:V
}
function blend(a:P,b:P,u:number):P{
  return {x:mix(a.x,b.x,u),y:mix(a.y,b.y,u),z:mix(a.z,b.z,u)}
}
export function boardThrough(c:Motor,a:Person,t:number,index:number,start:P,landing:P,arrivalAngle:number,
  reverse:boolean,portal:Portal,keepOpen=false){
  const {seat,door,side,high,rear,sill,rail}=portal
  const [hx,hy,hz]=seat.hip
  const destination=c.at(hx,hy-seatHipY,hz)
  const walk=walkToDoor(c,index,t,start,landing,arrivalAngle,reverse)
  // Give the outward-swinging door room to pass the pelvis.
  const clearance=clamp((door.hinge[2]-door.handle[2])*.14,.08,.16)
  const retreat=c.at(door.handle[0]+side*(.325+clearance),0,door.handle[2]-(high?.15:.262))
  retreat.y=landing.y
  const release=keepOpen?0:ramp(t,.334,.447)
  const outside=blend(walk.point,retreat,release)
  if(!keepOpen)outside.y-=clamp(1.01-door.handle[1],.02,.11)*weight(t,.241,.324,.409,.515)
  // Cross the doorway ahead of the rear wheel. Cap the pelvis height by
  // the measured overhead lip as the shoulders turn and the knees fold.
  const headroom=rail[1]-.78
  const throughY=Math.min(headroom,hy+(high?.067:.161))-seatHipY
  const through=c.at(sill[0]+side*(high?.041:.004),throughY,
    rear?sill[2]+.025:high?sill[2]-.028:hz+.061)
  const cross=ramp(t,.46,.709)
  const pos=blend(outside,through,cross)
  if(high){
    // Advance beside the cab as the inside leg reaches for the step.
    const advance=.106*weight(t,.433,.541,.571,.684)
    pos.x+=advance*Math.sin(c.yaw);pos.z+=advance*Math.cos(c.yaw)
  }
  // Lift after the leading boot has reached the truck's step. In a low
  // saloon the head must duck before crossing the lip, not after it.
  pos.y=mix(outside.y,through.y,high?ramp(t,.557,.699):ramp(t,.465,.65))
  if(!high)pos.y-=clamp((hy-.615)*.67,0,.069)*weight(t,.47,.574,.623,.682)
  const settle=ramp(t,.716,high?.924:.917)
  const q=blend(pos,destination,settle)
  // Shift weight over the inner handle before settling against the backrest.
  // In the truck the middle occupant closes from the outboard cushion.
  const bench=high&&Math.abs(hx)<.33
  const pull=c.mount&&!rear?weight(t,.68,.782,.833,.921):0
  const along=(high||rear?0:.086*weight(t,.58,.698,.86,.961))+pull*(high?.018:.047)
  const outboard=bench?.287*weight(t,.661,.826,.875,.997):0
  const depth=.126+clamp((door.hinge[2]-hz-.99)*.9,0,.057)
  const edge=high||rear?0:depth*weight(t,.622,.771,.844,.957)
  const across=side*((high?.029:.007)*pull+outboard+edge)
  q.x+=across*Math.cos(c.yaw)+along*Math.sin(c.yaw)
  q.z+=along*Math.cos(c.yaw)-across*Math.sin(c.yaw)
  a.yaw=walk.yaw+(seat.yaw??0)*settle+
    side*(.51*ramp(t,.386,.476)-(high?.155:.415)*weight(t,.457,.568,.618,.77))
  a.sit=ramp(t,high?.576:.56,high?.879:.824)
  a.speed=t<.20?Math.min(2,dist(a,q)*60):0
  a.travel+=a.speed/60
  a.place(q)
}
function original(side:number,rear:boolean){
 const index=(side<0?1:0)+(rear?2:0)
 const door=rig.doors[index],seat=rig.seats[index]
 const sill:V=[door.sill[0],door.sill[1],seat.hip[2]+(rear?.184:.125)]
 const rail:V=[side*.677,rear?1.342:1.322,rear?-.761:.032]
 return {index,seat,door,sill,rail,high:false,side,rear}
}
export function board(c:Motor,a:Person,t:number,side:number,start:P,landing:P,arrivalAngle:number,reverse=false,rear=false,keepOpen=false){
 const portal=original(side,rear)
 boardThrough(c,a,t,portal.index,start,landing,arrivalAngle,reverse,portal,keepOpen)
}
export function supports(a:Person,c:Motor,side:number,t:number,landing:P,rear=false,reverse=false,keepOpen=false){
 const result:Partial<PoseFrame>={rear,transfer:t}
 const inverse=new Quaternion().setFromEuler(new Euler(c.pitch*a.sit,a.yaw,c.roll*a.sit,'YXZ')).invert()
 const rel=(p:P):V=>new Vector3(p.x-a.x,p.y-a.y,p.z-a.z).applyQuaternion(inverse).toArray()
 const {index,sill,seat}=original(side,rear)
 const ankle=(i:number)=>rel(stagedFoot(c,index,t,landing,i,seat,sill))
 result.mountFeet=[ankle(0),ankle(1)]
 if(reverse)stepAway(result,a,c,index,side,t,landing,keepOpen)
 result.mountPlant=weight(t,.231,.275,.963,.999)
 result.plant=result.mountFeet[side>0?0:1]
 result.plantWeight=weight(t,.301,.329,.636,.64)
 const door=rig.doors[rear?2:0]
 const {hinge,handle:grip}=door
 const open=aperture(t,keepOpen)
 const angle=-open*rig.limits.doorAngle
 const lift=.014*Math.sin(Math.PI*clamp(5*open))
 const sn=Math.sin(angle),cs=Math.cos(angle)
 const gx=hinge[0]+(grip[0]-hinge[0]+lift)*cs+(grip[2]-hinge[2])*sn
 const gz=hinge[2]+(grip[2]-hinge[2])*cs-(grip[0]-hinge[0]+lift)*sn
 const hold=keepOpen?0:weight(t,.241,.329,.41,.491)
 const pillar=weight(t,.518,.652,.689,.888)
 const pullOff=weight(t,.41,.477,.483,.501)
 const grasp=c.at(side*(gx+(rear?.039:.043)+.102*pullOff),grip[1]+.065,gz-.066-.038*pullOff)
 // Place the palm on the measured lip of the front or rear roof rail.
 // Drop clear of the lip before rotating the forearm back into the cabin.
 const clear=weight(t,.702,.732,.747,.807)
 const brace=c.at(side*((rear?.698:.695)+.012*clear),(rear?1.298:1.278)-.051*clear,rear?-.761:.032)
 // Opposite hand on the inner pull. Project the grip through the same
 // hinge rotation as the panel; opening and closing use one reversible arc.
 const inside=door.innerHandle
 const dx=inside[0]-hinge[0]-(rear?.048:.056),dz=inside[2]-hinge[2]-.059
 result.close=rel(c.at(side*(hinge[0]+dx*cs+dz*sn),inside[1]+.058,hinge[2]+dz*cs-dx*sn))
 result.closeWeight=weight(t,.551,.708,.902,.994)
 result.closeYaw=c.yaw-a.yaw+side*(angle+(rear?.516:.634))
 result.reachYaw=c.yaw-a.yaw
 result.reach=rel(hold>pillar?grasp:brace)
 result.reachWeight=Math.max(hold,pillar)
 return result
}
