// SPDX-License-Identifier: MIT
import type {Entity,Vec} from '../content/schema'
import type {Physics} from '../kernel/physics'
import {G,type Corners,type Vehicle} from '../kernel/protocol'
import {delta,dot,forward,vadd} from '../kernel/math'
import {advanceAxles,toVehicle,vehicleClearance} from './riding'
import {steerCabin} from './steering'
import {hubX} from './cabin'
import {cabinWitness} from './cabinContact'
import {tyreSection} from './tyreSection'
import {roadFit,strutLimit,type RoadFit} from './suspension'

const climb=1.48

/** A bumper resting on a kerb may meet a post on the turning arc.
 * Retry straight, easing a pinched tyre by at most one rack return
 * step if the requested steering angle cannot fit. */
export function rollOff(p:Physics,e:Entity,v:Vehicle,foot:Vec,steer:number,dt:number,
                        exempt:string[],boundary:(q:Vec,yaw:number,roll:number)=>string|undefined){
  const s=e.ride!,{yaw,pitch,speed}=v
  const straight=advanceAxles(s,foot,yaw,pitch,speed*dt,0).p
  if(p.outside(straight)||p.outside(vadd(straight,forward(yaw),.65*Math.sign(speed))))return
  const eased=steerCabin(s,{steer:v.steer,steerRate:0},0,speed).steer
  for(const rack of eased===steer?[steer]:[steer,eased]){
    const fit=roadFit(p,s,foot,straight,yaw,v,rack,speed,dt,0)
    if(typeof fit==='string')continue
    const check=(q:Vec,a:number,b=fit.roll)=>vehicleClearance(p,e,q,yaw,a,rack,true,b,exempt)
    const block=check(fit.p,fit.pitch)
    if(block&&p.mutable.includes(block))continue
    const slide=block&&skid(p,e,block,foot,v,fit,yaw,rack,speed,dt,check)
    if(block&&!slide||boundary(fit.p,yaw,fit.roll))continue
    return {fit,rack,slide}
  }
}

/** A low edge can carry the underbody while the wheels travel over it.
 * The static obstacle stays in every test. A frontal impact above the
 * tyre centre or any obstacle without a clear vertical escape still stops
 * the vehicle. The rise and lost speed come from this slice of motion. */
export function skid(p:Physics,e:Entity,hit:string,old:Vec,v:Vehicle,fit:RoadFit,
                     yaw:number,steer:number,speed:number,dt:number,
                     clear:(q:Vec,pitch:number,roll?:number)=>string|null){
  const s=e.ride!,r=s.wheelRadius,b=s.wheelbase
  const springTravel=strutLimit(s)
  const m=cabinWitness(p,e,hit,v,{...fit,yaw,steer,tyre:false})
  if(!m)return
  const point=delta(m.at,fit.p)
  const height=dot(point,toVehicle([0,1,0],yaw,fit.pitch,fit.roll))
  const deltaH=old[1]-fit.p[1]
  if(e.body?.shape!=='box')return
  const held=Math.max(0,deltaH+Math.abs(Math.sin(v.pitch)-Math.sin(fit.pitch))*e.body.size[2]*.5+
    Math.abs(Math.sin(v.roll)-Math.sin(fit.roll))*e.body.size[0]*.5)
  const travel=Math.abs(speed)*dt
  const budget=Math.min(r*.64,held+.006+travel*climb)
  const along=dot(point,toVehicle([0,0,-1],yaw,fit.pitch,fit.roll))
  // When a ledge is already supporting the floor, the unconstrained
  // springs may drop the bumper through it. Test the old body plane at
  // the new XZ, including the grade already accounted for by controls().
  // Allow this only on departure or with the ledge between the axles.
  // At the very edge the witness can switch from the top face to the
  // side face while the floor is still supported. Keep checking the
  // outgoing pose across that change of face.
  const supported=held>0&&(along*speed<0||m.normal[1]>.75&&(!speed||Math.abs(along)<b*.5))
  // A wheel rolling uphill by less than one Float32 position increment
  // must still clear the edge after the engine stores the body position.
  const rounding=Math.max(Math.abs(old[0]),Math.abs(old[2]))*2**-23
  let grade=speed*Math.sin(v.pitch)>0?(travel+rounding)*Math.abs(Math.sin(v.pitch)):0
  // When reversing up a bank, the rear overhang may already rest on
  // a steeper face than the wheelbase. Follow the contact tangent only
  // for a loaded, uphill drive. A vertical lip cannot supply this lift.
  const bank=grade>0&&Math.hypot(v.pitch,v.roll)>.15&&m.normal[1]>.5&&m.normal[1]<.85&&
    height<r+held+.02
  if(bank){
    const rise=-dot(delta(fit.p,old),[m.normal[0],0,m.normal[2]])/m.normal[1]
    grade=Math.max(grade,Math.min(travel*climb,rise)+rounding)
  }
  const carried:Vec=[fit.p[0],old[1]+grade,fit.p[2]]
  const keep=(supported||bank||held>0&&m.normal[1]>.5&&speed*Math.sin(v.pitch)<0)&&!clear(carried,v.pitch,v.roll)
  const raised=v.pitch<0?2:1
  const falling=v.axles?.falling?.some(d=>d< -2)
  const tipping=(!!((v.axles?.air??0)&raised)&&Math.abs(v.pitch)>.22||
    falling&&Math.abs(v.pitch)>.12)&&deltaH>0&&m.normal[1]>.4
  const lift=(amount:number,axis:number)=>{
    const pitch=fit.pitch+axis*amount/b
    if(Math.abs(pitch)>.84)return
    // The opposite hub is the pivot, including the tilted wheel axis.
    // The small cosine correction keeps a loaded strut within stroke.
    const raise=axis?Math.abs(Math.sin(pitch)-Math.sin(fit.pitch))*b*.5+
      Math.max(0,Math.cos(fit.pitch)-Math.cos(pitch))*
      ((r+springTravel)*Math.cos(fit.roll)+Math.max(s.cabin!.track,s.cabin!.rearTrack??0)*.5*Math.abs(Math.sin(fit.roll))):amount
    const q:Vec=[fit.p[0],fit.p[1]+raise,fit.p[2]]
    if(clear(q,pitch))return
    return {p:q,pitch,raise,roll:fit.roll}
  }
  let best:ReturnType<typeof lift>
  if(!tipping&&!keep&&(height>Math.min(r+.012,.48)+held||height<.12||!lift(budget,0)))return
  // A bumper well ahead of the tyre cannot roll up a steep, convex
  // obstacle. A tiny overlap may nevertheless clear on every vertical
  // retry, especially with the suspension allowance reapplied per tick.
  // Check the actual grade across the contact patch. A single triangle
  // normal at the corner is unstable. A low lip with a flat top and no
  // matching surface behind it is still handled by the lift budget.
  const direction=Math.sign(speed)
  if(!tipping&&direction*along>Math.abs((direction>0?s.frontHub!:s.rearHub!)[2])+r){
    const tangent=toVehicle([0,0,-direction],yaw,0)
    const half=.04*r,range=r*.5
    const ahead=p.support(vadd(m.at,tangent,half),range,range)
    if(ahead?.id===hit){
      const behind=p.support(vadd(m.at,tangent,-half),range,range)
      const start=behind?.id===hit?behind:p.support(m.at,range,range)
      const span=start===behind?2*half:half
      if(start?.id===hit&&ahead.y-start.y>span*(climb+direction*Math.tan(fit.pitch)))return
    }
  }
  // On a nose/tail landing the other axle can still fall. Rotate the
  // chassis back towards level and let gravity slide it down the bank.
  // Bound the correction by this step's fall and test the entire shell.
  if(tipping){
    const fall=Math.min(deltaH,.04)
    const pitch=v.pitch-Math.sign(v.pitch)*Math.min(2*dt,fall/b)
    for(const slide of [0,fall]){
      const q:Vec=[fit.p[0]+slide*m.normal[0],old[1],fit.p[2]+slide*m.normal[2]]
      if(p.outside(q)||clear(q,pitch,v.roll))continue
      let lo=0,hi=fall
      for(let i=0;i<7;i++){
        const mid=(lo+hi)/2
        q[1]=old[1]-mid
        if(clear(q,pitch,v.roll))hi=mid
        else lo=mid
      }
      if(lo<.0001)continue
      q[1]=old[1]-lo
      best={p:q,pitch,roll:v.roll,raise:deltaH-lo}
      break
    }
  }
  if(!tipping)for(const axis of [Math.sign(along),0]){
    let a=0,b=budget,trial=lift(b,axis)
    if(!trial)continue
    for(let i=0;i<6;i++){
      const mid=(a+b)/2,q=lift(mid,axis)
      if(q){trial=q;b=mid}else a=mid
    }
    if(!best||trial.raise<best.raise)best=trial
    if(!axis)break
  }
  if(keep&&(!best||best.p[1]>carried[1]))
    best={p:carried,pitch:v.pitch,roll:v.roll,raise:deltaH+grade}
  if(!best)return
  const work=Math.max(0,Math.min(best.raise,best.p[1]-(keep?carried[1]:old[1])))
  const remaining=speed*speed-2*G*work
  if(remaining<0)return
  const springs:Corners=[0,0,0,0],up=Math.cos(best.pitch)*Math.cos(best.roll)
  let unladen=0
  for(let i=0;i<4;i++){
    if(i===1&&s.cabin!.trike){
      springs[1]=springs[0]
      if(unladen&1)unladen|=2
      continue
    }
    const r=i<2?s.frontRadius??s.wheelRadius:s.wheelRadius
    const hub:Vec=[hubX(s,i),r+fit.springs[i],i<2?s.frontHub![2]:s.rearHub![2]]
    const initial=toVehicle(hub,yaw,fit.pitch,fit.roll)
    const rise=best.raise+toVehicle(hub,yaw,best.pitch,best.roll)[1]-initial[1]
    const at=fit.springs[i]-rise/up
    springs[i]=Math.min(springTravel,Math.max(-springTravel,at))
    hub[1]=r+springs[i]
    const t=tyreSection(s,i,yaw,best.pitch,best.roll,steer)
    if(!t)return
    const centre=vadd(vadd(best.p,toVehicle(hub,yaw,best.pitch,best.roll)),t.offset)
    const blocked=(q:Vec)=>p.blocked(q,t.shape,[e.id,'player'],t.rotation)
    if(blocked(centre)){
      // Rotating around the opposite axle changes the horizontal contact
      // too. Retrace the entire remaining stroke along the strut.
      const axis=toVehicle([0,1,0],yaw,best.pitch,best.roll)
      const top=vadd(centre,axis,springTravel-springs[i])
      if(blocked(top))return
      const press=p.castFixedShape(top,centre,t.shape,t.rotation)
      if(!press||press.distance<.003||blocked(vadd(top,axis,.003-press.distance)))return
      springs[i]=springTravel-press.distance+.003
    }else if(at< -springTravel)unladen|=1<<i
  }
  fit.p=best.p;fit.pitch=best.pitch;fit.roll=best.roll;fit.springs=springs
  const air=((unladen&3)===3?1:0)|((unladen&12)===12?2:0)
  if(air)fit.axles={front:0,rear:0,...fit.axles,air:air|(fit.axles?.air??0)}
  // A fully extended wheel cannot keep accelerating below the chassis.
  if(fit.axles?.falling&&unladen){
    const lower=Math.min(0,(best.p[1]-old[1])/dt-b*Math.abs(best.pitch-v.pitch)/dt)
    const f=fit.axles.falling
    for(let i=0;i<4;i++)if(unladen&(1<<i))f[i]=Math.max(lower,f[i])
    fit.axles.front=(f[0]+f[1])/2
    fit.axles.rear=(f[2]+f[3])/2
  }
  return {speed:Math.sign(speed)*Math.sqrt(remaining),scrape:{id:hit,at:m.at,normal:m.normal,speed,normalSpeed:work/dt}}
}
