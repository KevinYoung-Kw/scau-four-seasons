// SPDX-License-Identifier: MIT
import {rollingEfficiency} from '../physics/vehicleDamage'
import R from '@dimforge/rapier3d-compat'
import type {Entity,Vec,Quat} from '../content/schema'
import type {Physics} from '../kernel/physics'
import {DT,RADIUS,type Position,type Motion,type Vehicle} from '../kernel/protocol'
import {approach,clamp,delta,dot,forward,mul,norm,right,rot,vadd,wave,xyz} from '../kernel/math'
import {steerCabin} from './steering'

type Spec=NonNullable<Entity['ride']>
const forkStop=.578
// Angular speed in rad/s. A save may be captured on any steering frame.
export const maxSteerRate=15
export const stopped=.04
/** Yaw about world up, then road pitch, then lean around the vehicle's long axis. */
export const vehicleQ=(yaw:number,pitch:number,roll=0):Quat=>{
  const a=Math.cos(yaw/2),b=Math.sin(yaw/2),c=Math.cos(pitch/2),d=Math.sin(pitch/2)
  const f=Math.cos(roll/2),g=Math.sin(roll/2)
  return [a*d*f+b*c*g,b*c*f-a*d*g,-b*d*f+a*c*g,a*c*f+b*d*g]
}
export function toVehicle(local:Vec,yaw:number,pitch:number,roll=0):Vec{
  const [u,v,z]=local,c=Math.cos(pitch),s=Math.sin(pitch)
  const x=u*Math.cos(roll)-v*Math.sin(roll),y=u*Math.sin(roll)+v*Math.cos(roll)
  return vadd(vadd([0,y*c-z*s,0],right(yaw),x),forward(yaw),-y*s-z*c)
}
export const vehicleBody=(p:Vec,s:Spec,yaw:number,pitch:number,roll=0)=>vadd(p,toVehicle(s.offset,yaw,pitch,roll))
export const vehicleFoot=(p:Vec,s:Spec,yaw:number,pitch:number,roll=0)=>vadd(p,toVehicle(s.offset,yaw,pitch,roll),-1)
export type Fit={p:Vec;pitch:number;front:number;rear:number}
export function forkPoint(s:Spec,p:Vec,steer:number):Vec{
  return forkAbout(s,p,steer,s.steeringPivot??[0,0,0])
}
export function forkAxle(s:Spec,steer:number):Vec{
  return steer?forkAbout(s,[1,0,0],steer,[0,0,0]):[1,0,0]
}
function forkAbout(s:Spec,p:Vec,steer:number,pivot:Vec):Vec{
  const v=delta(p,pivot)
  const a=mul(s.steeringAxis,1/norm(s.steeringAxis)),[x,y,z]=a
  const cross:Vec=[y*v[2]-z*v[1],z*v[0]-x*v[2],x*v[1]-y*v[0]]
  const c=Math.cos(steer)
  return vadd(vadd(vadd(pivot,v,c),cross,Math.sin(steer)),a,dot(a,v)*(1-c))
}

/** World simulation and articulated models share an unwrapped crank angle.
 * An ankle follows the spindle with a mild heel lift on the return
 * stroke. The shoe and the pedal rotate together about the axle. */
export function pedalPose(pedals:NonNullable<Spec['pedals']>,side:-1|1,angle:number,weight=0){
  const p=side<0?pedals.left:pedals.right,c=Math.cos(angle),s=Math.sin(angle)
  const o=pedals.pivot,y=p[1]-o[1],z=p[2]-o[2]
  const rise=y*c-z*s,back=y*s+z*c,r=Math.max(.001,Math.hypot(y,z))
  const pitch=-weight*(.132+.196*back/r+.021*rise/r)
  const point:Vec=[p[0],o[1]+rise+Math.cos(pitch)*pedals.shoeOffset,o[2]+back+Math.sin(pitch)*pedals.shoeOffset]
  return {point,pitch,up:rise/r,aft:back/r}
}

/** A stationary rider braces the near shoe alongside the bike. The
 * opposite shoe crosses the frame to the footboard or resting pedal.
 * Only the lower end of the central rider capsule rises with that shoe;
 * the walk, the planting side and headroom keep their normal clearances. */
export function boardingSole(s:Spec,v:Pick<Vehicle,'pitch'|'crank'>,side:number){
  const foot=s.pedals?pedalPose(s.pedals,side<0?1:-1,v.crank??0).point:side<0&&s.deck?s.deck.rear:s.foot
  return Math.max(0,foot[1]*Math.cos(v.pitch)-foot[2]*Math.sin(v.pitch))
}

/** Signed target shared with the motor's acoustic load calculation. */
export function driveTarget(s:Spec,m:Motion){
  return m.brake?0:m.forward*(m.forward>=0?s.maxSpeed:s.cabin?4.3:s.pedals?1.41:2.15)
}

/** Front hub velocity in the plane of the bank. In a steady turn it is
 * perpendicular to the projected wheel axle. The inclined steering stem
 * and trail move the hub sideways as well as changing its heading. */
export function rollingArc(s:Spec,steer:number,roll:number){
  if(!steer)return {curvature:0,ratio:1}
  if((!s.cabin||s.cabin.trike)&&s.steeringPivot&&s.frontHub&&s.rearHub&&s.frontHub[2]<s.rearHub[2]){
    const hub=toVehicle(forkPoint(s,s.frontHub,steer),0,0,roll)
    const axle=toVehicle(forkAxle(s,steer),0,0,roll)
    // Cancel the same pitch bias as rollAxles. A raked fork raises the
    // hub even on a level road. Gradients themselves do not change lock.
    const rearY=s.rearHub[0]*Math.sin(roll)+s.rearHub[1]*Math.cos(roll)
    const dz=s.rearHub[2]-hub[2],tan=(rearY-hub[1]+((s.frontRadius??s.wheelRadius)-s.wheelRadius))/dz,c=1/Math.sqrt(1+tan*tan)
    const length=c*(dz-hub[1]*tan),z=c*(axle[2]+axle[1]*tan)
    // With rear travel 1 the hub travels (-k L, -c - k x) in XZ.
    // Dot with the axle to solve for curvature k. Reject singular rigs
    // and retain the vehicle save contract on cumulative wheel turns.
    const lever=length*axle[0]+hub[0]*z
    if(dz>0&&length>0&&lever>0&&steer*z<0){
      const ratio=c*length*Math.hypot(axle[0],z)/lever
      if(ratio<=1.24)return {curvature:-c*z/lever,ratio}
    }
  }
  return {curvature:Math.tan(steer)/s.wheelbase,ratio:1/Math.cos(steer)}
}

/** The input targets a road turn. Find the matching mechanical angle
 * before damping it, respecting the physical stop even when stationary. */
function forkDemand(s:Spec,desired:number,roll:number){
  if(!desired||!s.steeringPivot||!s.frontHub||!s.rearHub)return desired
  let angle=desired
  for(let i=0;i<3;i++){
    const road=Math.atan(rollingArc(s,angle,roll).curvature*s.wheelbase)
    const next=clamp(angle+(desired-road),-forkStop,forkStop)
    if(Math.abs(angle-next)<1e-6)return next
    angle=next
  }
  return angle
}

/** The road angle is converted to the real inclined fork below. Use
 * this envelope in route tests too, so the controller never assumes a
 * fixed steering ratio or reads a particular vehicle id. */
export function cycleLock(s:Spec,speed:number,wet=0,depth=0){
  const u=Math.abs(speed)
  const grip=8.4*(1-.23*clamp(wet)-.16*clamp(depth/.95))
  return Math.min(forkStop/(1+.068*u),Math.atan(grip*s.wheelbase/Math.max(1,u*u)))
}

/** A person pushes and can pull back on the crossbar. When released,
 * gravity and rolling resistance act along the last free-running arc.
 * Limit lateral acceleration by steering less at a run, not by braking. */
function push(v:Vehicle,s:Spec,m:Motion,wet:number,immersion:number,held:boolean,loadRatio:number){
  const load=v.axles?.air===3?0:1
  const target=m.brake?0:m.forward*(m.forward<0?Math.min(s.maxSpeed,1.66):m.sprint?s.maxSpeed:Math.min(s.maxSpeed,2.28))
  const power=target>v.speed&&target>0?rollingEfficiency(v):1
  const pull=(m.brake?7.2:v.speed*target<0?5.7:!target?4.35:3.52*power)/(1+loadRatio*.26)
  const grade=Math.sin(v.pitch)*9.81
  const grip=1-clamp(wet)*.22
  const limitCoast=Math.max(s.maxSpeed,Math.abs(v.speed))
  const free=clamp(v.speed-grade*load*DT,-limitCoast,limitCoast)
  const speed=(held?approach(v.speed,target,clamp(pull-grade*Math.sign(target-v.speed)*.55,.78,8)*grip*load*DT):
    approach(free,0,(.95+.045*free*free)*load*DT/(1+loadRatio*.53)))/(1+DT*clamp(immersion/.5)*(1+Math.abs(v.speed)))
  const limit=Math.min(.612,Math.atan(5.4*grip*s.wheelbase/Math.max(1,speed*speed)))
  const steer=approach(v.steer,held?-m.right*limit:0,(held?3.75:.86)*DT)
  const curvature=(v.axles?.air??0)&1?0:Math.tan((steer+v.steer)*.5)/s.wheelbase
  const pivot=held&&!m.forward&&!m.brake&&!speed&&m.right&&load?steer*3.24:0
  return {speed,steer,steerRate:(steer-v.steer)/DT,change:(pivot||speed*curvature)*DT,roll:v.roll,
    lateral:speed*speed*curvature,frontRatio:1/Math.cos(steer)}
}

/** Centre-line bicycle model. Rear contact follows a circular arc, front
 * contact covers a longer distance. Limit curvature, especially at speed. */
export function controls(v:Vehicle,s:Spec,m:Motion,wet=0,immersion=0,occupied=true,loadRatio=0){
  if(s.cart)return push(v,s,m,wet,immersion,occupied,loadRatio)
  const pedals=s.pedals
  const desired=driveTarget(s,m)
  const opposing=v.speed*desired<0
  // Motor assist builds after manoeuvring speed and fades near the governor.
  // Releasing the throttle, braking and reversing keep their original response.
  const assist=desired>v.speed?clamp((v.speed-1.65)/1.65)*clamp((s.maxSpeed-v.speed)/1.45):0
  // A human rider reaches a power limit at speed and rolls further on
  // release. A backpedalling chassis is pushed backwards with the feet.
  const grade=Math.sin(v.pitch)*Math.sign(desired)
  const pull=pedals?clamp((desired<0?1.73:Math.min(2.48,5.9/Math.max(1,v.speed)))-5.65*grade,.38,3.75):
    clamp(4.55+assist*Math.min(.95,s.maxSpeed*.115)-Math.sin(v.pitch)*Math.sign(desired)*5,2.12,5.7)
  const coast=pedals?clamp((v.speed<0?1.72:.64)+.009*v.speed*v.speed+5.65*Math.sin(v.pitch)*Math.sign(v.speed),.18,4.1):
    clamp(2.13+Math.sin(v.pitch)*Math.sign(v.speed)*5,.72,3.45)
  // Blend traction from the wetness under the tyres. Active braking loses
  // more authority than motor drag. Zero wetness preserves dry replays.
  const traction=1-clamp(wet)*(m.brake?.22:.12)
  // Keep full dry stops close to a second without sharpening town-speed stops.
  const braking=7.65+1.12*clamp((Math.abs(v.speed)-4.8)/1.65)
  // Longer gearing and less abrupt coasting in a road vehicle. Grade is
  // measured from wheel contacts. Routes and nearby places never enter here.
  const motor=clamp((desired<0?1.47:Math.min(2.36,19/Math.max(1,v.speed)))-7.45*grade,.52,3.6)
  const engineBrake=clamp(.44+.0036*v.speed*v.speed+7*Math.sin(v.pitch)*Math.sign(v.speed),.11,4.4)
  const rate=s.cabin?(m.brake?6.5:opposing?4.45:desired===0?engineBrake:motor):
    m.brake?braking:opposing?6.35:desired===0?coast:pull
  // The motor and brakes act through loaded contact patches. Airborne
  // controls can still move the fork, but cannot steer a ballistic arc.
  const air=v.axles?.air??0,load=air===3?0:1
  const power=desired>v.speed&&desired>0&&!opposing&&!m.brake?rollingEfficiency(v):1
  const rollSpeed=approach(v.speed,opposing?0:desired,rate*traction*load*DT*power)
  // Continuous water resistance on submerged wheels and chassis. No
  // proximity rule, pre-emptive braking, forced exit or disabled throttle.
  const drag=clamp(immersion/.95)*(.86+1.24*Math.abs(rollSpeed))
  const speed=rollSpeed/(1+DT*drag)
  const u=Math.abs(speed)
  let steer:number,steerRate:number
  if(s.cabin){
    const rack=steerCabin(s,v,-m.right,speed,wet,immersion)
    steer=rack.steer;steerRate=rack.steerRate
  }else{
    const max=cycleLock(s,u,wet,immersion)
    const demand=forkDemand(s,-m.right*max,v.roll)
    const frequency=m.right?42:48,decay=Math.exp(-frequency*DT),err=v.steer-demand
    const k=v.steerRate+frequency*err
    // Opposite lock can ask the damped fork for 17.8 rad/s. Limit both
    // swept travel and the derivative carried into the next tick or save.
    const step=maxSteerRate*DT
    steer=clamp(demand+(err+k*DT)*decay,v.steer-step,v.steer+step)
    steerRate=clamp((v.steerRate-frequency*k*DT)*decay,-maxSteerRate,maxSteerRate)
    // A legacy pose may sit just outside today's stop with outward momentum.
    const end=Math.max(forkStop,Math.abs(v.steer))
    if(Math.abs(steer)>end){steer=Math.sign(steer)*end;steerRate=0}
    else if(Math.abs(demand-steer)<.00028&&Math.abs(steerRate)<.01){steer=demand;steerRate=0}
  }
  const midpoint=(steer+v.steer)*.5
  const arc=s.cabin&&!s.cabin.trike?undefined:rollingArc(s,midpoint,v.roll)
  const curvature=air&1?0:(arc?.curvature??Math.tan(midpoint)/s.wheelbase)
  const change=speed*curvature*DT
  const lateral=speed*speed*curvature
  const lean=clamp(Math.atan2(lateral,9.81)*.43,-.206,.206)
  let roll=approach(v.roll,lean,DT*(u<.65?1.65:1.02))
  if(Math.abs(speed)<stopped)roll=approach(roll,0,DT*2)
  return {speed,steer,steerRate,change,roll,lateral,frontRatio:arc?.ratio??1}
}
export function advanceAxles(s:Spec,p:Vec,yaw:number,pitch:number,distance:number,change:number){
  const a=wave(yaw+change),half=change*.5
  const rear=s.rearHub?.[2]??s.wheelbase*.5
  const d=distance*(half?Math.sin(half)/half:1)
  const pivot=vadd(p,forward(yaw+half,pitch),d)
  return {yaw:a,p:vadd(pivot,delta(forward(a,pitch),forward(yaw,pitch)),rear)}
}
/** Cast under both tyre contact patches. The steered fork has trail; sampling
 * just the unturned hub overstates the front height on a cross slope. */
export function fitWheels(physics:Physics,e:Entity,foot:Vec,yaw:number,lastPitch=0,initial=false,steer=0,roll=0):Fit|undefined{
  const s=e.ride!,r=s.wheelRadius
  const tyre=(front:boolean)=>{
    const hub=front?s.frontHub??[0,r,-s.wheelbase/2]:s.rearHub??[0,r,s.wheelbase/2]
    const q=vadd(hub,[0,-(front?s.frontRadius??r:r),0])
    return toVehicle(front&&steer?forkPoint(s,q,steer):q,0,0,roll)
  }
  const front=tyre(true),rear=tyre(false)
  const sample=(pt:Vec,pitch:number)=>{
    const r=pt===front?s.frontRadius??s.wheelRadius:s.wheelRadius
    const point=vadd(foot,toVehicle(pt,yaw,pitch))
    const direct=physics.support(point,initial?.31:.135,initial?.36:.15)
    if(direct)return direct.y
    // A thin expansion joint can miss a point ray. Accept two supporting
    // lips within the tyre footprint only. A single lip is a real drop.
    const run=forward(yaw+(pt===front?steer:0))
    for(const offset of [.16*r,.34*r]){
      const a=physics.support(vadd(point,run,offset),.135,.15)
      const b=physics.support(vadd(point,run,-offset),.135,.15)
      if(a&&b&&Math.abs(a.y-b.y)<.47*r){
        const sag=r-Math.sqrt(r*r-offset*offset)
        return Math.max(a.y,b.y)-sag
      }
    }
  }
  let pitch=lastPitch
  const tilt=(a:number,b:number)=>{
    const l=rear[2]-front[2],h=front[1]-rear[1]
    return Math.asin(clamp((a-b)/Math.hypot(l,h),-1,1))-Math.atan2(h,l)
  }
  let a=sample(front,pitch),b=sample(rear,pitch)
  if(a==null||b==null)return
  pitch=tilt(a,b)
  if(Math.abs(pitch)>.38)return
  if(Math.abs(pitch-lastPitch)>.002){
    a=sample(front,pitch);b=sample(rear,pitch)
    if(a==null||b==null)return
    pitch=tilt(a,b)
  }
  if(Math.abs(pitch)>.38)return
  const y=b+rear[2]*Math.sin(pitch)-rear[1]*Math.cos(pitch)+.003
  if(!initial&&Math.abs(y-foot[1])>.072)return
  const mid=physics.support([foot[0],y,foot[2]],.14,.22)
  // The chassis needs clearance, not a third wheel touching the ground.
  if(mid&&mid.y-y>.095)return
  return {p:[foot[0],y,foot[2]],pitch,front:a,rear:b}
}

/** One source for the clearance test and its matching impact manifold.
 * The tyre arcs are tested at the four real corners. Leave the space
 * beneath the overhangs open on ramps and through drainage channels. */
export function cabinShell<T>(spec:Spec,[w,h,l]:Vec,hull:(offset:Vec,size:Vec)=>T):T{
  const deck=Math.min(.43,spec.wheelRadius*.82)
  return hull([0,(deck+h)/2,0],[w,h-deck,l])||
    hull([0,(deck+.22)/2,0],[w*.84,Math.max(.06,deck-.22),spec.wheelbase*.93])
}
/** Narrow-phase profile shared by clearance and the resulting witness.
 * Only evaluate after the broad hull has already contacted something. */
export function bikeProfile<T>(spec:Spec,h:number,size:Vec,steer:number,hull:(offset:Vec,size:Vec)=>T,bottom=.12):T{
  // The lower fairing sits inside the broad steering envelope. Keep the
  // bars at full width and, when authored, allow the lower front tyre to
  // turn about the actual pivot without giving it handlebar width.
  const {below,bands,frontHalfWidth}=spec.clearance!
  if(below<=bottom)return hull([0,(h+bottom)*.5,.04],size)
  const end=size[2]/2+.04
  const band=(from:number,to:number,half:number)=>hull([0,(below+bottom)/2,(from+to)/2],[half*2,below-bottom,to-from])
  let hit=hull([0,(h+below)/2,.04],[size[0],h-below,size[2]])
  if(!hit){
    const tyre=spec.tyres?.[0]
    const front=tyre&&spec.frontHub&&frontHalfWidth?Math.max(frontHalfWidth,
      Math.abs(forkPoint(spec,spec.frontHub,steer)[0])+(spec.frontRadius??spec.wheelRadius)*Math.abs(Math.sin(steer))+
      tyre.width*.5+Math.abs(tyre.offsetX)):size[0]/2
    hit=band(.04-size[2]/2,bands[0][0],Math.min(size[0]/2,front))
  }
  for(let i=0;!hit&&i<bands.length;i++)hit=band(bands[i][0],bands[i+1]?.[0]??end,bands[i][1])
  return hit
}

/** Body and helmet use the frame drawn in the view. Also reserve the upright
 * width so braking beside a pillar cannot trap a leaning rider. */
export function vehicleClearance(p:Physics,e:Entity,foot:Vec,yaw:number,pitch:number,steer=0,occupied=true,roll=0,pushable:string[]=[],inCart=false):string|null{
  if(e.body?.shape!=='box')return 'invalid-body'
  const spec=e.ride!,[w,h,l]=e.body.size,ignore=occupied?['player',e.id,...pushable]:[e.id,...pushable],q=vehicleQ(yaw,pitch,roll)
  const hull=(offset:Vec,size:Vec,skip=ignore)=>p.blocked(vadd(foot,toVehicle(offset,yaw,pitch,roll)),
    new R.Cuboid(size[0]/2,size[1]/2,size[2]/2),skip,q)
  // Every next kinematic translation is stored as Float32. Check that
  // round trip so a barely separated bumper, bar or cart cannot become
  // embedded after the step, especially far from the origin.
  const body=vehicleBody(foot,spec,yaw,pitch,roll)
  foot=vehicleFoot([Math.fround(body[0]),Math.fround(body[1]),Math.fround(body[2])],spec,yaw,pitch,roll)
  // Manoeuvring clearance can extend past the bumper by 96 mm on a
  // bike, or more on an offset chassis. A loose bin must not start
  // moving across that air gap. Keep all other obstacles in the sweep.
  const rearContact=(id:string|null):string|null=>{
    if(!id||!p.wheelieBins.has(id))return id
    const centre=vehicleBody(foot,spec,yaw,pitch,roll)
    if(dot(delta(p.p(id),centre),forward(yaw))>-l*.5)return id
    const bin=p.object(id).collider(0),frame=p.object(e.id)
    for(let i=0;i<frame.numColliders();i++){
      if(bin.intersectsShape(frame.collider(i).shape,xyz(centre),rot(q)))return id
    }
    return vehicleClearance(p,e,foot,yaw,pitch,steer,occupied,roll,[...pushable,id],inCart)
  }
  if(spec.cabin){
    if(occupied&&spec.cabin.trike&&spec.cabin.eye[1]+.16>h){
      const [x,y,z]=spec.cabin.eye
      const head=hull([x,y,z],[.39,.32,.39])
      if(head)return head
    }
    return rearContact(cabinShell(spec,e.body.size,hull))
  }
  if(spec.cart){
    const lift=Math.min(.075,h*.25)
    const hit=hull(vadd(spec.offset,[0,lift*.5,0]),[w,h-lift,l])
    if(hit||!occupied)return hit
    if(inCart){
      const basket=spec.basket!,z=basket.floor[2]-.26*basket.base[1],seat=basket.floor[1]
      // Above the folded gate the legs and outstretched toes lead the
      // collision. The rear operator is no longer behind the handlebar.
      // Reserve shoulder room to rise from the basket beside a wall.
      const torso=hull([0,seat+.48,z],[2*RADIUS+.008,1.08,2*RADIUS+.008])
      if(torso)return torso
      const legs:Vec=[0,(seat+.158)*.5,z-.438],size:Vec=[.435,seat+.038,.678]
      const toe=hull(legs,size)
      if(!toe||pitch>=0)return toe
      // Over a lip the toes reach the lower slab before either axle.
      // Allow a knee bend only against an upward face. Keep the full
      // shoe sweep against walls and adjacent obstacles.
      const floor=p.staticContact(toe,vadd(foot,toVehicle(legs,yaw,pitch,roll)),size,q)
      if(!floor||floor.normal[1]<.78)return toe
      const tuck=Math.min(.34,-Math.sin(pitch)*.76)
      return hull(legs,size,[...ignore,toe])||
        hull(vadd(legs,[0,tuck*.5,0]),[size[0],size[1]-tuck,size[2]])
    }
    // Include the walking operator in the swept volume, especially when
    // reversing or swinging the handle out around the inside rear wheel.
    const driver=vadd(foot,toVehicle([0,0,spec.seat[2]],yaw,pitch,roll))
    const floor=p.support(driver,.16,.19,ignore)
    if(!floor||p.outside(driver))return 'road.edge'
    // Leave a small margin for the float32 body round trip. A legal
    // push pose must also fit the walker's capsule after letting go.
    return p.standBlocker([driver[0],floor.y+.003,driver[2]],ignore,.014,.002)
  }
  const fork=Math.abs(steer)*.19
  // The delivery box can reach beyond the rear margin. Probe just
  // that strip for bins without lengthening the steering sweep.
  if(spec.offset[2]>.096&&p.wheelieBins.size){
    const extra=spec.offset[2]-.096
    const bin=hull([0,h*.5,l*.5+.096+extra*.5],[w,h-.012,extra])
    if(bin&&p.wheelieBins.has(bin))return rearContact(bin)
  }
  const centre:Vec=[0,h*.5+.060,.04],size:Vec=[w+.015+fork,h-.120,l+.112]
  let hit=hull(centre,size),contactCentre=centre,contactSize=size
  if(hit&&spec.clearance)hit=bikeProfile(spec,h,size,steer,(at,dimensions)=>{
    const id=hull(at,dimensions)
    if(id){contactCentre=at;contactSize=dimensions}
    return id
  })
  if(hit&&h>.42&&spec.frontHub&&spec.rearHub){
    // A single broad box gives the entire vehicle the handlebar width down
    // to the brake discs. On a crossfall an empty corner can then hit the
    // slope at full speed. Refine only contacts with the load-bearing floor.
    // Keep the original swept envelope against every other obstacle.
    const r=spec.wheelRadius
    const surface=(z:number)=>p.support(vadd(foot,toVehicle([0,0,z],yaw,pitch)),.14,.22)?.id
    // A tyre, contact patch and handlebar corner can span two collision
    // tiles. At such a seam the support ID changes before the overhang
    // leaves the old tile. Check its actual contact normal as well.
    const ground=()=>{
      const n=p.staticContact(hit!,vadd(foot,toVehicle(contactCentre,yaw,pitch,roll)),contactSize,q)?.normal
      if(!n)return 0
      // A narrow fore/aft overhang can catch the vertical edge of a
      // support tile on a steep approach. Confirm an upward face on
      // that same collider. Never borrow it for a lateral scrape.
      if(contactSize!==size&&Math.abs(dot(n,forward(yaw)))>Math.SQRT1_2)
        return Math.max(n[1],p.staticContact(hit!,vadd(foot,toVehicle(centre,yaw,pitch,roll)),size,q)?.normal[1]??0)
      return n[1]
    }
    if(surface(0)===hit||surface(spec.frontHub[2])===hit||surface(spec.rearHub[2])===hit||ground()>.64){
      const deck=Math.min(h*.55,Math.max(.2,1.36*r))
      const half=Math.min(w*.5,1.15*r+fork*.25)
      const width=Math.min(w+fork,r+fork)
      const mid=(spec.frontHub[2]+spec.rearHub[2])/2
      hit=hull(centre,size,[...ignore,hit])||
        hull([0,(h+deck)/2,.04],[size[0],h-deck,size[2]])||
        hull([0,(deck+.12)/2,.072],[half*2,deck-.12,spec.wheelbase*.68])||
        hull([0,(deck+.12)/2,mid],[width,deck-.12,spec.wheelbase+2*r])||
        hull([0,(deck+.19)/2,.04],[width,deck-.19,size[2]])
    }
  }
  if(!hit&&occupied)hit=hull([0,spec.seat[1]+.49,spec.seat[2]-.132],[.61,1.07,.67])
  if(!hit&&Math.abs(roll)>.018){
    // Reserve the upright bars and rider when a turn ends. Its lower
    // section must match the leaned one or an empty corner can snag a kerb.
    const up=vehicleQ(yaw,pitch)
    const upright=(at:Vec,[x,y,z]:Vec)=>p.blocked(vadd(foot,toVehicle(at,yaw,pitch)),
      new R.Cuboid(x*.5,y*.5,z*.5),ignore,up)
    const extent:Vec=[.628,1.674,l+.104]
    hit=upright([0,.97,.04],extent)
    if(hit&&spec.clearance?.frontHalfWidth)hit=bikeProfile(spec,1.807,extent,steer,upright,.133)
  }
  return rearContact(hit)
}

/** Lazy so the open road pays for one probe. Tight courtyards and
 * embankments can sample more than one radius, heading and side. */
export function* parkingOptions(p:Physics,a:Position,id:string,fallback:Position[],s?:Spec,load:string[]=[]){
  if(s?.cart){
    // A narrow gallery can have room for a cart alongside the player
    // but no way around the body if the handle points straight at them.
    for(const [ahead,side] of [[s.seat[2]+.27,0],[s.seat[2]+.11,0],[.04,.69],[.04,-.69],
      [.14,.78],[.14,-.78],[s.seat[2]+.58,0],[s.seat[2]+.94,0]])for(let n=0;n<24;n++){
      const angle=wave(a.yaw+(n%2?-1:1)*Math.ceil(n/2)*Math.PI/12)
      const yaw=wave(angle+Math.sign(side)*Math.PI/2)
      const foot=vadd(vadd(a.p,forward(yaw),ahead),right(yaw),side)
      // Small casters sit below the uphill edge of an inclined bay
      // when seeded at the operator's elevation. Start on the local deck.
      const road=p.support(foot,.49,.59)
      if(!road)continue
      foot[1]=road.y+.003
      if(p.outside(foot)||p.cast(vadd(a.p,[0,.72,0]),vadd(foot,[0,.72,0]),.225,[id,'player',...load]))continue
      yield {spot:{p:foot,yaw,pitch:0},close:true}
    }
    for(const spot of fallback)yield {spot,close:false}
    return
  }
  if(s?.cabin){
    // Search from the passenger's actual doorstep, without spawning the
    // rear overhang on the player. The entire hull must fit at the result.
    for(let n=0;n<24;n++)for(const entry of s.cabin.entry.slice(0,2)){
      const yaw=wave(a.yaw+(n%2?-1:1)*Math.ceil(n/2)*Math.PI/12)
      const foot=delta(a.p,toVehicle([entry[0]+Math.sign(entry[0])*.33,0,entry[2]],yaw,0))
      if(!p.outside(foot))yield {spot:{p:foot,yaw,pitch:0},close:true}
    }
    for(const spot of fallback)yield {spot,close:false}
    return
  }
  // Try the current floor first, indoors or out. Wheel support, rider
  // clearance and a valid step-off must all be available at the same pose.
  for(const offset of [0,Math.PI/16,-Math.PI/16,Math.PI/6,-Math.PI/6])
  for(const d of [1.91,1.32,2.34])for(const angle of [.75,-.75,1.5,-1.5,0,2.28,-2.28,Math.PI]){
    const yaw=offset?wave(a.yaw+offset):a.yaw
    const foot=vadd(a.p,forward(yaw+angle),d)
    // Trace the *approach*, not the width of a scooter at the player's
    // waist. Starting a wider sweep inside the wall rejects every heading
    // when leaning on it. Full vehicle and transfer checks follow placement.
    if(p.outside(foot)||p.cast(vadd(a.p,[0,.71,0]),vadd(foot,[0,.71,0]),RADIUS-.012,[id,'player']))continue
    yield {spot:{p:foot,yaw,pitch:0},close:true}
    // Facing along a narrow embankment keeps both tyres on the same path.
    yield {spot:{p:foot,yaw:wave(yaw+angle+(angle>=0?-1:1)*Math.PI/2),pitch:0},close:true}
  }
  // If the available strip is oblique to both the line of sight and
  // the kerb, search headings independently. Keep the swept approach
  // and the entire boarding path subject to the normal geometry checks.
  for(const d of [1.91,1.46,2.32])for(let n=0;n<36;n++){
    const radial=a.yaw+(n+.5)*Math.PI/18
    const foot=vadd(a.p,forward(radial),d)
    if(p.outside(foot)||p.cast(vadd(a.p,[0,.71,0]),vadd(foot,[0,.71,0]),RADIUS-.012,[id,'player']))continue
    for(const turn of [2,-2,4,-4,0,6,-6,8,-8,10,-10,12])
      yield {spot:{p:foot,yaw:wave(radial+turn*Math.PI/12),pitch:0},close:true}
  }
  for(const spot of fallback)yield {spot,close:false}
}
