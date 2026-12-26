// SPDX-License-Identifier: MIT
import type {Entity,Vec} from '../content/schema'
import {DT,type Vehicle} from '../kernel/protocol'
import {chassisMass,type Physics} from '../kernel/physics'
import {approach,clamp,delta,dot,forward,mul,norm,right,rot,vadd,vec,wave,xyz} from '../kernel/math'
import {crush} from './vehicleDamage'
import {rollCorners} from '../systems/cabin'
import {rollAxles} from '../systems/axles'
import {roadFit} from '../systems/suspension'
import {vehicleBody,vehicleClearance,vehicleFoot,vehicleQ} from '../systems/riding'
import {basketLoad} from '../systems/basket'

export type Crash={a:Entity;b:Entity;incoming:Vec;occupied:boolean;cause?:number}
type Face={at:Vec;n:Vec;lever:number}
const cross=(r:Vec,n:Vec)=>r[2]*n[0]-r[0]*n[2]

/** Narrow phase is still the wheel / chassis sweep. Once it reports an
 * actual hit, reconstruct the horizontal contact patch in the final poses.
 * A broad bumper hitting square-on must not select an arbitrary corner. */
export function contactPatch(a:Vec,yaw:number,size:Vec,b:Vec,angle:number,other:Vec):Face{
  const d=delta(b,a),axes=[right(yaw),forward(yaw),right(angle),forward(angle)]
  const radius=(n:Vec,i:number,s:Vec)=>(Math.abs(dot(n,axes[i]))*s[0]+Math.abs(dot(n,axes[i+1]))*s[2])*.5
  let gap=-Infinity,n=axes[0]
  for(const u of axes){
    const separation=Math.abs(dot(d,u))-radius(u,0,size)-radius(u,2,other)
    if(separation>gap){n=dot(d,u)<0?mul(u,-1):u;gap=separation}
  }
  const t:Vec=[-n[2],0,n[0]],x=dot(d,t)
  const l=radius(t,0,size),r=radius(t,2,other)
  const shared=(Math.min(l,x+r)+Math.max(-l,x-r))*.5
  const at=vadd(vadd(a,n,radius(n,0,size)+gap*.5),t,shared)
  at[1]=(Math.min(a[1]+size[1]*.5,b[1]+other[1]*.5)+Math.max(a[1]-size[1]*.5,b[1]-other[1]*.5))*.5
  return {at,n,lever:cross(delta(at,b),n)}
}

export function velocity(v:Vehicle,speed=v.speed):Vec{
  const loose=v.coast?.slide
  return loose?[loose.x,0,loose.z]:mul(forward(v.yaw),speed)
}

/** A constrained driver gives up momentum along the rolling axis.
 * A parked frame is free to move in either horizontal direction and to
 * yaw at the contact lever. Friction acts on the resulting motion, never
 * on approach. All bodies are still tested against the environment. */
export function strike(p:Physics,fleet:Record<string,Vehicle>,request:Crash,deform=crush){
  const {a,b,occupied,incoming}=request
  if(a.body?.shape!=='box'||b.body?.shape!=='box'||!a.ride||!b.ride)return
  const v=fleet[a.id],w=fleet[b.id]
  const pa=vec(p.object(a.id).nextTranslation()),pb=vec(p.object(b.id).nextTranslation())
  const {at,n,lever}=contactPatch(pa,v.yaw,a.body.size,pb,w.yaw,b.body.size)
  const previous=velocity(w),turn=w.coast?.slide?.spin??0
  const drive=forward(v.yaw),along=dot(drive,n)
  const closing=dot(delta(incoming,previous),n)-turn*lever
  const m=chassisMass(b,false),own=chassisMass(a,occupied)
  const [width,,length]=b.body.size,inertia=m*(width*width+length*length)/12
  const impulse=Math.max(0,closing)*(1+.095*clamp((closing-.35)/2))/(1/m+lever*lever/inertia+(occupied?along*along:1)/own)
  // A vehicle pinned between a bumper and masonry can't acquire free
  // flight on every tick. Inspect the space just ahead of its full shell.
  if(impulse>0&&!w.coast){
    const foot=vehicleFoot(pb,b.ride,w.yaw,w.pitch,w.roll)
    const q=vadd(foot,n,Math.min(.012,Math.max(.001,impulse/m*DT)))
    const skip=[a.id,...basketLoad(p,b,w)]
    const obstacle=vehicleClearance(p,b,q,w.yaw,w.pitch,w.steer,false,w.roll,skip)
    if(obstacle&&!p.fleet.has(obstacle)){
      // A pinned vehicle still receives a load even though it cannot slide.
      deform(a,v,pa,n,closing,at)
      deform(b,w,pb,mul(n,-1),impulse/m,at)
      return
    }
  }
  const post=vadd(incoming,n,-impulse/own)
  if(occupied){
    const limit=Math.max(2.55,a.ride.maxSpeed)
    v.speed=clamp(dot(post,drive),-limit,limit)
  }
  if(impulse<=1e-6)return
  deform(a,v,pa,n,impulse/own,at)
  deform(b,w,pb,mul(n,-1),impulse/m,at)
  const linear=vadd(previous,n,impulse/m),speed=norm(linear)
  const spin=clamp(turn+impulse*lever/inertia,-35,35)
  if(speed<.016&&Math.abs(spin)<.018)return
  const scale=speed>65?65/speed:1
  const slide={x:linear[0]*scale,z:linear[2]*scale,spin,source:a.id}
  const data={at,normal:n,impulse,speed:speed*scale,spin,sourceMass:own,mass:m}
  return {data,slide}
}

type Boundary=(p:Vec,yaw:number,roll:number)=>string|undefined

/** Integrate the centre, then fit the actual wheelbase on every swept
 * substep. Odometer measures the full displacement. Wheels turn only
 * by the rolling component, even during a sideways slide. */
export function slideChassis(p:Physics,e:Entity,v:Vehicle,wet:number,boundary:Boundary){
  const skid=v.coast!.slide!,s=e.ride!,shape=e.body
  if(shape?.shape!=='box')throw Error('slide-without-chassis')
  let foot=vehicleFoot(p.p(e.id),s,v.yaw,v.pitch,v.roll)
  p.ensure(foot)
  const f=forward(v.yaw),r=right(v.yaw),start=velocity(v)
  const water=p.waterAt(foot)?.depth??0
  const scale=1/(1+DT*clamp(water/.92)*(.86+1.24*norm(start)))
  const loss=DT*(v.axles?.air===3?0:9.81*(1-.31*clamp(wet)))
  const radius=Math.hypot(shape.size[0],shape.size[2])*.5
  // Integrate up to the instant of rest, even if it occurs inside a tick.
  // A light bicycle nudging a coach can settle within the first 11 ms.
  const decay=(u:number,k:number)=>{
    const drop=k*loss,end=approach(u,0,drop)*scale
    const mean=(u+end)*.5*(drop>Math.abs(u)?Math.abs(u)/drop:1)
    return {end,mean}
  }
  const travel=decay(dot(start,f),s.cabin?.48:.24),lateral=decay(dot(start,r),.64)
  const angular=decay(skid.spin,.83/Math.max(.25,radius))
  const linear=vadd(mul(f,travel.mean),r,lateral.mean),spin=angular.mean
  const terminal=vadd(mul(f,travel.end),r,lateral.end)
  const distance=norm(linear),extent=distance+Math.abs(spin)*radius
  const steps=Math.max(1,Math.ceil(extent*DT/.044)),dt=DT/steps
  const ids=s.basket?basketLoad(p,e,v):[]
  let blocked:string|undefined
  for(let i=0;i<steps;i++){
    const yaw=wave(v.yaw+spin*dt),guess=vadd(foot,linear,dt)
    const progress=dot(linear,forward(yaw))
    const road=s.cabin||s.cart?roadFit(p,s,foot,guess,yaw,v,v.steer,progress,dt,0):undefined
    const fit=road??rollAxles(p,s,{p:foot,...v},guess,yaw,v.steer,v.roll,v.axles,progress,dt)
    if(typeof fit==='string'){blocked=fit;break}
    const roll=road&&typeof road!=='string'?road.roll:v.roll
    const test=(at:Vec,a:number,b:number,c:number)=>{
      const hit=p.outside(at)||boundary(at,a,c)||vehicleClearance(p,e,at,a,b,v.steer,false,c,ids)
      if(hit!==skid.source)return hit
      // The empty bike's handlebar sweep is wider than its parked shape.
      // Permit release of this contact only while the gap is increasing.
      const o=p.object(hit),centre=vehicleBody(at,s,a,b,c)
      const q=o.rotation(),pos=o.translation(),body=p.object(e.id)
      const from=body.translation(),oldQ=body.rotation(),to=xyz(centre),newQ=rot(vehicleQ(a,b,c))
      // All cabin and load-bed panels share one body pivot. Collider zero
      // can be the far end of a sedan reversing into a parked bicycle.
      let prev=Infinity,next=Infinity
      for(let i=0;i<body.numColliders();i++){
        const shell=body.collider(i).shape
        for(let j=0;j<o.numColliders();j++){
          const other=o.collider(j).shape
          const before=shell.contactShape(from,oldQ,other,pos,q,.38)
          const after=shell.contactShape(to,newQ,other,pos,q,.38)
          if(before)prev=Math.min(prev,before.distance)
          if(after)next=Math.min(next,after.distance)
        }
      }
      if(next>prev+.000001&&next>=-.002)
        return vehicleClearance(p,e,at,a,b,v.steer,false,c,[...ids,hit])
      return hit
    }
    const hit=test(fit.p,yaw,fit.pitch,roll)
    // Keep the safe fraction of a final contact step. Otherwise a 3 cm
    // unspent gap can repeatedly admit and then cancel the same push.
    let used=1
    if(hit){
      blocked=hit
      let hi=1
      used=0
      const path=delta(fit.p,foot)
      for(let j=0;j<7;j++){
        const k=(hi+used)*.5,part=vadd(foot,path,k)
        const facing=wave(v.yaw+spin*dt*k)
        const slope=v.pitch+k*(fit.pitch-v.pitch),bank=v.roll+k*(roll-v.roll)
        if(test(part,facing,slope,bank))hi=k
        else used=k
      }
      used=Math.max(0,used-.00055/Math.max(.00055,extent*dt))
      if(!used)break
    }
    const d=progress*dt*used
    if(road&&typeof road!=='string'){
      rollCorners(s,v,d,spin*dt*used)
      v.springs=road.springs
    }
    // A glancing hit can spend most of its energy spinning the empty
    // cart. Count the caster arc even when the axle barely translates.
    v.odometer+=(s.cart?Math.hypot(distance,spin*s.wheelbase):distance)*dt*used
    v.wheelTravel+=d
    v.frontTravel+=d/Math.cos(v.steer)
    if(s.pedals&&d<0)v.crank=(v.crank??0)-d/(s.wheelRadius*s.pedals.ratio)
    foot=vadd(foot,delta(fit.p,foot),used)
    v.yaw=wave(v.yaw+spin*dt*used)
    v.pitch+=(fit.pitch-v.pitch)*used;v.roll+=(roll-v.roll)*used
    if(fit.axles)v.axles=fit.axles;else delete v.axles
    if(hit)break
  }
  const o=p.object(e.id)
  p.watchChassis(e.id)
  o.setNextKinematicTranslation(xyz(vehicleBody(foot,s,v.yaw,v.pitch,v.roll)))
  o.setNextKinematicRotation(rot(vehicleQ(v.yaw,v.pitch,v.roll)))
  const limit=Math.max(s.maxSpeed,2.55)
  v.speed=blocked?0:clamp(dot(terminal,forward(v.yaw)),-limit,limit)
  skid.x=terminal[0];skid.z=terminal[2];skid.spin=angular.end
  const settled=!travel.end&&!lateral.end&&!angular.end&&v.axles?.air!==3
  return {blocked,velocity:linear,stop:!!blocked||settled}
}

/** A second bump can occur while the other vehicle is already tumbling
 * or lying on its side. Preserve its previous three-axis momentum.
 * A world-space contact impulse here replaces a second roll trigger. */
export function strikeLoose(p:Physics,v:Vehicle,request:Crash,steer:number){
  const {a,b,occupied,incoming}=request
  const source=p.object(a.id),receiver=p.object(b.id)
  // The tumbling frame has one hull. Locate the actual contacting panel
  // of the other vehicle before resolving the single impulse.
  const hull=receiver.collider(0)
  let hit=source.collider(0).contactCollider(hull,.23)
  for(let i=1;i<source.numColliders();i++){
    const contact=source.collider(i).contactCollider(hull,.23)
    if(contact&&(!hit||contact.distance<hit.distance))hit=contact
  }
  if(!hit)return
  const n=vec(hit.normal1),at=vec(hit.point2),r=delta(at,vec(receiver.worldCom()))
  const closing=dot(n,delta(incoming,vec(receiver.velocityAtPoint(hit.point2))))
  if(closing<=.01)return
  const drive=forward(v.yaw),along=dot(drive,n),own=chassisMass(a,occupied)
  const lever:Vec=[r[1]*n[2]-r[2]*n[1],r[2]*n[0]-r[0]*n[2],r[0]*n[1]-r[1]*n[0]]
  const [x,y,z]=lever
  if(!receiver.isDynamic())p.balance(b,'loose',steer)
  const q=receiver.effectiveWorldInvInertia()
  const ang=dot(lever,[q.m11*x+q.m12*y+q.m13*z,q.m21*x+q.m22*y+q.m23*z,q.m31*x+q.m32*y+q.m33*z])
  const mass=receiver.mass()
  const impulse=1.028*closing/(1/mass+(occupied?along*along:1)/own+Math.max(0,ang))
  receiver.applyImpulseAtPoint(xyz(mul(n,impulse)),hit.point2,true)
  if(occupied){
    const limit=Math.max(2.55,a.ride!.maxSpeed)
    v.speed=clamp(dot(incoming,drive)-along*impulse/own,-limit,limit)
  }
  return {at,normal:n,impulse,speed:norm(vec(receiver.linvel())),spin:receiver.angvel().y,sourceMass:own,mass}
}
