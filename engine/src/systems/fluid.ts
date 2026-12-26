// SPDX-License-Identifier: MIT
import type {Entity,Vec} from '../content/schema'
import type {WaterSample} from '../content/water'
import type {Physics} from '../kernel/physics'
import {DT,EYE,G,type Actor,type Immersion} from '../kernel/protocol'
import {clamp,norm,vec,xyz,mul} from '../kernel/math'

export const swimDraft=1.27
export function immersion(physics:Physics,a:Actor):Immersion|undefined{
  const contact=physics.waterAt(a.p)
  if(!contact)return
  const swimming=!a.riding&&!a.seated&&!a.transition&&contact.depth>(a.water?.swimming?1.035:1.125)
  // The signed waterline belongs to the body, independent of the camera.
  // Hysteresis prevents repeated events when a stroke straddles the surface.
  const below=swimming&&contact.depth>EYE+(a.water?.submerged?-.07:.04)
  return below?{...contact,swimming,submerged:true}:{...contact,swimming}
}

/** Approximate displacement for a treading human, with a continuous
 * knee -> shoulder transition. A fall can take the eyes below the surface.
 * Contact impulses and the actual capsule still decide whether feet land. */
export function wade(a:Actor,q:WaterSample){
  const depth=q.level-a.p[1]
  const fraction=clamp(depth/swimDraft)
  const [x,z]=q.body.flow
  const buoyancy=clamp((depth-.12)/.89)
  const acceleration=-(1-buoyancy)*G+buoyancy*clamp((depth-swimDraft)*29,-G,18)
  // A kick changes water-relative velocity. Releasing it restores positive
  // buoyancy. The controller still resolves the bed and low overhangs.
  const stroke=a.water?.swimming?a.motion.vertical??0:0
  const drag=fraction*(6.9+Math.abs(a.v[1])*.47)
  const push=stroke<0?stroke*(a.motion.sprint?2.28:1.64)*drag:
    stroke*clamp((depth-swimDraft)*4)*12
  const force=acceleration*(1+Math.min(stroke,0))+push
  const vertical=Math.max(-32,(a.v[1]+DT*force)/(1+DT*drag))
  return {vertical,speed:1-.52*fraction,driftX:x*fraction,driftZ:z*fraction}
}
export type Splash={id:string;at:Vec;level:number;immersion:number;speed:number;vertical:number}
export function splash(q:WaterSample,p:Vec,v:Vec):Splash{
  return {id:q.body.id,at:[p[0],q.level,p[2]],level:q.level,immersion:q.level-p[1],
    vertical:v[1],speed:norm(v)}
}

/** A sphere uses its true submerged cap. For boxes project their oriented
 * height and approximate the fraction linearly. This is a centre-of-mass
 * buoyancy model with water-relative quadratic drag, not a fluid grid. */
export function displacement(p:Physics,e:Entity){
  const id=e.id,b=e.body!,pos=p.p(id)
  if(b.shape==='lathe')throw Error('fixed-body-has-no-displacement')
  let r:number,surface:WaterSample|undefined
  if(b.shape==='ball')r=b.radius
  else{
    // Rotation only changes the sampled height. Reject dry columns before
    // reading Rapier, then resolve stacked water layers at the actual base.
    surface=p.water.at(pos[0],pos[2])
    if(!surface)return
    const {x,y,z,w}=p.object(id).rotation(),[u,h,v]=b.size
    r=Math.abs(x*y+z*w)*u+Math.abs(.5-x*x-z*z)*h+Math.abs(y*z-w*x)*v
  }
  const bottom=pos[1]-r
  if(surface&&bottom>surface.level)return
  // Inside the upper layer it is already the highest valid sample. Below
  // its nominal bed defer to WaterField for bed tolerance and lower layers.
  const sample=surface&&bottom>=surface.level-surface.body.depth?surface:p.water.at(pos[0],pos[2],bottom)
  if(!sample)return
  const base:Vec=[pos[0],bottom,pos[2]]
  const volume=b.shape==='ball'?4*Math.PI*r*r*r/3:b.size[0]*b.size[1]*b.size[2]
  const h=clamp(sample.level-bottom,0,2*r)
  const displaced=b.shape==='ball'?Math.PI*h*h*(r-h/3):volume*h/(2*r)
  return {base,sample,volume,displaced}
}
export function floatBody(p:Physics,e:Entity){
  const wet=displacement(p,e)
  if(!wet||wet.displaced<=0)return
  const o=p.object(e.id)
  if(!o.isDynamic())return
  const {sample,volume,displaced}=wet
  const [cx,cz]=sample.body.flow
  const v=vec(o.linvel()),a=vec(o.angvel()),m=o.mass()
  const submerged=Math.sqrt(displaced/volume)
  const speed=Math.hypot(v[0]-cx,v[1],v[2]-cz)
  // An implicit drag step dissipates rather than reverses velocity, even
  // when a small hollow ball enters the water at throwing speed.
  const drag=1/(1+DT*submerged*(4.8+speed*1.65))
  const lift=G*displaced*sample.body.density/m
  const next:Vec=[cx+(v[0]-cx)*drag,(v[1]+(lift-G)*DT)*drag+G*DT,cz+(v[2]-cz)*drag]
  if(o.isSleeping()&&lift<=G&&speed<.002)return
  o.setLinvel(xyz(next),true)
  o.setAngvel(xyz(mul(a,1/(1+DT*submerged*5.8))),true)
}
