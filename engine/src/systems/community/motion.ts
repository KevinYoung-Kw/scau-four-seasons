// SPDX-License-Identifier: MIT
import {heightRatio,residentHalf,residentHeight,residentPoint,stature} from './stature'
import type {Vec} from '../../content/schema'
import {approach,clamp,delta,dist,dot,forward,look,plane,right,rot,vadd,wave,xyz,yawQ,zero} from '../../kernel/math'
import {DT,HZ,RADIUS} from '../../kernel/protocol'
import type {World} from '../../kernel/world'
import {feet,lift} from './bound'
import {laceAt} from '../story/lace'
import type {Emit,Intent,Person} from './state'

export function decide(m:Person,id:string,tick:number,to:Intent,reason:string,emit:Emit,focus?:string,cause?:number){
  if(m.intent===to&&m.reason===reason)return
  const from=m.intent
  m.intent=to;m.since=tick;m.reason=reason
  emit('resident.intent',id,focus,{from,to,reason},cause)
}
export function face(m:Person,at:Vec,rate=4.35){
  const angle=wave(look(m.p,at)-m.yaw)
  m.yaw=wave(m.yaw+clamp(angle,-rate*DT,rate*DT))
}
export const lowered=(m:Person)=>.35*clamp(m.crouch??0)
/** Match projectResident's standing capsule. Move the centre down by
 * exactly the reduction in half-height so the player's shots still hit
 * the feet at the same height, including immediately after a load. */
export function projectHeight(w:World,id:string,m:Person,t=w.state.tick){
  const depth=m.lace?laceAt((t-m.lace.at)/HZ)?.depth??0:0
  // Feet stay on the same support. Torso height follows the shared bend
  // curve fitted to the rig rather than changing to crouch in one tick.
  const drop=Math.max(lowered(m),depth*(.523+.336*depth))
  w.physics.resizeResident(id,stature(w,id,m),drop)
}
/** Before accepting a validated height edit, test its standing headroom.
 * Omitting cm restores the authored profile, including legacy bodies. */
export function heightBlocker(w:World,id:string,cm?:number){
  const m=w.state.social!.people[id],next=cm===undefined?residentHeight(w.defs.get(id)):cm/100
  if(residentHalf(next)<=residentHalf(stature(w,id,m)))return null
  return w.physics.residentOverhead(id,feet(m,w.state.tick),next)
}
export function project(w:World,id:string,m:Person){
  const body=w.physics.object(id)
  if(m.crouch!==undefined||m.lace)projectHeight(w,id,m)
  body.setNextKinematicTranslation(xyz(feet(m,w.state.tick)))
  body.setNextKinematicRotation(rot(yawQ(m.yaw)))
}
export function atHeight(p:Vec,y=1.26):Vec{return [p[0],p[1]+y,p[2]]}
/** A clear sightline is a query against the same pillars, low walls,
 * transferred props and people as a thrown object. It never pages a sector. */
export function visible(w:World,from:Vec,to:Vec,ignore:string[],size=.015){
  return !w.physics.cast(from,to,size,ignore)
}
export function notices(w:World,id:string,actor:Person,target:string,p:Vec,height=1.15){
  const d=plane(actor.p,p)
  if(d>20||Math.abs(p[1]-actor.p[1])>4.5)return false
  const dotXZ=Math.cos(wave(look(actor.p,p)-actor.yaw-(actor.headYaw??0)))
  if(d>2.45&&dotXZ<-.14)return false
  const held=w.actor.held
  const h=stature(w,id,actor),from=h===undefined?actor.p:feet(actor,w.state.tick)
  return visible(w,atHeight(from,(1.53-lowered(actor))*heightRatio(h)),atHeight(p,height),
    [id,target,...target==='player'?[held??'',w.actor.device?.offhand?.id??'']:[]])
}

/** Project one small foot displacement onto an actual supporting face.
 * No teleport if a graph edge is now occupied. Watch the same floor
 * clearance as a standing player, even if the camera is crouched. */
export function advance(w:World,id:string,m:Person,want:Vec,speed:number,options:{face?:boolean;slide?:boolean;item?:string;run?:boolean}={}){
  const d=plane(want,m.p),heading=look(m.p,want)
  if(d<.001){m.v=zero();return true}
  const turning=options.face!==false
  if(turning)face(m,want,options.run?7:6)
  const alignment=Math.cos(heading-m.yaw)
  // Plant the feet through a U-turn. Accelerate along the new surveyed
  // edge rather than carrying sideways momentum into the corner of a wall.
  if(options.run&&alignment<.19){m.v=zero();return true}
  const stride=options.run?Math.min(d/DT,approach(Math.hypot(m.v[0],m.v[2]),speed*clamp(alignment*1.18),17*DT)):
    Math.min(d/DT,speed*(turning?clamp(alignment+.12,.15,1):1))
  const dir=forward(heading)
  const v:Vec=options.run?[dir[0]*stride,0,dir[2]*stride]:
    [approach(m.v[0],dir[0]*stride,15*DT),0,approach(m.v[2],dir[2]*stride,15*DT)]
  return displace(w,id,m,v,options)
}

// Match routes hand over one verified edge at a time. Keep momentum in
// the saved velocity, including on a braking or turning tick. An unmoving
// plant succeeds, whereas an attempted step into a solid reports false.
export function runLeg(w:World,id:string,m:Person,dest:Vec|undefined,pace:number,next?:Vec,watch?:Vec){
  const [x,,z]=m.v,speed=Math.hypot(x,z)
  const airborne=lift(m,w.state.tick)>0
  const d=dest?plane(m.p,dest):0
  let vx=0,vz=0
  if(dest&&pace>0&&d>.012){
    const dx=(dest[0]-m.p[0])/d,dz=(dest[2]-m.p[2])/d
    const heading=look(m.p,dest),bearing=watch?look(m.p,watch):heading
    // Keep a measured side-step square to the last sighting. A runner
    // commits the shoulders to the lane and leaves the glance to the head.
    const side=wave(bearing-heading)
    // A short withdrawal already facing an opponent is a backpedal.
    // Do not flip a sprint around as the last metre comes into range.
    const back=!!watch&&d<1.9&&speed<2.4&&Math.cos(side)<-.8&&
      Math.cos(bearing-m.yaw)>.8&&plane(m.p,watch)<5.4
    const strafe=!!watch&&(pace<=2.45||back)
    const torso=strafe?bearing-.42*Math.sin(side):heading+.31*Math.sin(side)
    // A final shoe-length adjustment should not spin the whole body.
    const adjust=!next&&d<.14
    if(!airborne&&!adjust){
      const turn=wave(torso-m.yaw),rate=(6.4-Math.min(1,speed/3.4)*2)*DT
      m.yaw=wave(m.yaw+clamp((Math.abs(turn)>3.06?Math.PI:turn)*.21,-rate,rate))
    }
    const facing=Math.cos(heading-m.yaw)
    const plant=strafe&&Math.abs(wave(bearing-m.yaw))>.7&&facing<.19
    const drive=strafe?(plant?0:.86+.14*Math.cos(side)):clamp((facing-.18)/.68)
    // A straight continuation carries speed through the node. Enter a
    // square turn on planted feet. Reserve a little braking capacity for
    // lateral correction and for the distance travelled on this tick.
    const bend=next?clamp(Math.cos(heading-look(dest,next))):0
    const exit=pace*bend*bend
    const limit=Math.sqrt(exit*exit+2*9.2*d)-.5*9.2*DT
    const target=Math.min(back?2.22:3.76,adjust?pace:pace*drive,limit,d/DT)
    vx=dx*target;vz=dz*target
  }else if(watch&&!airborne)face(m,watch,5.3)
  // Limit the change of the velocity vector, not only its magnitude.
  // Braking is stronger than push-off. No second push in mid-air.
  const dx=vx-x,dz=vz-z,change=Math.hypot(dx,dz)
  const budget=(dx*x+dz*z<0?11.8:8.4)*DT
  const f=airborne?0:change>budget?budget/change:1
  const v:Vec=[x+f*dx,0,z+f*dz]
  if(Math.hypot(v[0],v[2])<.018){m.v=zero();return true}
  return displace(w,id,m,v,{run:!!dest&&!airborne})
}

function displace(w:World,id:string,m:Person,v:Vec,options:{item?:string;slide?:boolean;run?:boolean}={}){
  const p=w.physics,h=stature(w,id,m),ignore=options.item?[id,options.item]:[id]
  let obstruction:string|null=null
  const tryStep=(dx:number,dz:number)=>{
    if(Math.abs(dx)+Math.abs(dz)<.00001)return false
    const step:Vec=[m.p[0]+dx,m.p[1],m.p[2]+dz]
    if(p.outside(step))return false
    const floor=p.support(step,.24,.31,ignore)
    if(!floor)return false
    step[1]=floor.y+.014
    // The walking probe is a little wider than a resident's actual
    // capsule. A visitor at shoulder contact would otherwise trap the
    // resident even when the next stride strictly increases separation.
    const contact=plane(w.actor.p,m.p)
    const separating=contact<2*RADIUS+.05&&plane(w.actor.p,step)>contact
    const skip=separating?[...ignore,'player']:ignore
    obstruction=p.standBlocker(step,skip,.094,0,h)
    // A centre ray can drop off a paving lip while the heel is still on
    // it. Keep the previous sole height for a shoe-thickness drop only,
    // and only if the whole capsule actually fits at that height.
    if(options.run&&obstruction?.startsWith('surface.')&&m.p[1]>step[1]&&m.p[1]-step[1]<.03){
      step[1]=m.p[1]
      obstruction=p.standBlocker(step,skip,.094,0,h)
    }
    if(obstruction)return false
    // Other walkers have already queued their proposed next pose.
    for(const [key,row] of Object.entries(w.state.social!.people)){
      if(key===id||!w.physics.object(key).isEnabled()||Math.abs(row.p[1]-step[1])>1.63)continue
      if(plane(row.p,step)<.52&&plane(row.p,step)<plane(row.p,m.p))return false
    }
    m.p=step;m.v=[dx*HZ,0,dz*HZ]
    w.society.footfall(id,m,floor.id)
    return true
  }
  const dx=v[0]*DT,dz=v[2]*DT
  if(tryStep(dx,dz))return true
  if(options.slide&&(tryStep(dx,0)||tryStep(0,dz)))return true
  // Recover from a glancing capsule contact against a static corner.
  // Footfall, support and actor clearance still run for the accepted step.
  // At a head-on wall neither forward diagonal is clear. Stop and replan.
  if(options.run&&String(obstruction).startsWith('surface.')){
    const length=Math.hypot(dx,dz)
    if(length>.00001)for(const angle of [.48,-.48,.98,-.98]){
      const c=Math.cos(angle),s=Math.sin(angle)
      const x=dx*c-dz*s,z=dz*c+dx*s
      const probe:Vec=[m.p[0]+.092*x/length,m.p[1],m.p[2]+.092*z/length]
      if(!p.standBlocker(probe,ignore,.094,0,h)&&tryStep(x*c,z*c))return true
    }
  }
  m.v=zero()
  return false
}
export function lookAtPlayer(w:World,people:Record<string,Person>,only?:string){
  const a=w.actor
  if(a.transition||a.righting||a.seated||a.riding)return
  let best='',quality=-1
  const eye=w.eye,aim=forward(a.yaw,a.pitch)
  for(const [id,m] of Object.entries(people)){
    if(only&&only!==id||w.defs.get(id)?.resident?.kit||m.handling||w.state.social?.match?.slots.some(x=>x.id===id))continue
    const mid=residentPoint(w,id,m.p,1.34),d=dist(eye,mid)
    if(d>2.76||Math.abs(m.p[1]-a.p[1])>1.14)continue
    const alignment=dot(aim,delta(mid,eye))/Math.max(.01,d)
    const upright=Math.cos(wave(look(a.p,m.p)-(a.facing?.yaw??a.yaw)))
    if(!only&&alignment<.24&&upright<.69&&d>1.08)continue
    const score=alignment+.21*upright-.148*d
    if(score<=quality&&!only||!visible(w,eye,mid,['player',id,...a.held?[a.held]:[]]))continue
    best=id;quality=score
  }
  return best||undefined
}
export function hear(w:World,id:string,m:Person,point:Vec,cause:number,power:number){
  const ear=residentPoint(w,id,m.p,1.54),d=dist(ear,point)
  if(d>power||d>2.5&&d>power*.34&&!visible(w,ear,point,[id,'player',w.actor.riding??'']))return
  // A sound carries a coarse bearing, never a hidden actor's live transform.
  m.heard={at:point.map(k=>Math.round(k*2)*.5) as Vec,tick:w.state.tick,cause}
}
/** A conflict with an approaching rider moves a pedestrian's own target,
 * never the vehicle. A blocked shoulder is allowed to stay blocked. */
export function shoulder(w:World,id:string,m:Person,traffic?:{id:string,p:Vec,speed:number,yaw:number,width:number,length:number}){
  const a=w.actor,r=traffic?.id??a.riding
  if(!r)return
  const v=traffic??w.state.vehicles[r],speed=Math.abs(v.speed),p=traffic?.p??a.p
  if(speed<1.5||Math.abs(m.p[1]-p[1])>1.05)return
  const q=delta(m.p,p),front=forward(v.yaw),side=right(v.yaw)
  const longitudinal=dot(q,front)*Math.sign(v.speed),offset=dot(q,side)
  const width=w.defs.get(r)?.body
  const clear=traffic?traffic.width/2+.62:width?.shape==='box'?width.size[0]/2+.62:.97
  const frontEdge=traffic?traffic.length/2:0
  if(longitudinal<.18||longitudinal>Math.min(13,frontEdge+1.7+speed*1.13)||Math.abs(offset)>clear)return
  if(!visible(w,residentPoint(w,id,m.p,1.46),atHeight(p,1.1),[id,r,'player']))return
  return vadd(m.p,side,(clear+.46-Math.abs(offset))*(offset<0?-1:1))
}
