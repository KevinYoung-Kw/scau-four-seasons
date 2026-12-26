// SPDX-License-Identifier: MIT
import R from '@dimforge/rapier3d-compat'
import type {Motor} from './drive'
import {rot,type Ground,type P} from './ground'

// The chassis is query-driven, not a Rapier rigid body. Letting Rapier
// sleep its own bodies would still leave every tyre sweep running.
export function still(c:Motor){
  return c.speed===0&&c.side===0&&c.omega===0&&c.steer===0&&c.impact===0&&
    Math.abs(c.vy)<1e-5&&Math.abs(c.axles.rollRate)<1e-5&&Math.abs(c.axles.pitchRate)<1e-5&&
    c.grounded===c.wheels.length&&c.axles.patches.every(w=>w.contact&&w.load>0&&Number.isFinite(w.bottom))
}

type Surface={
  shape:R.Shape,at:P,rotation:R.Rotation,extents?:P,border?:number
}
function same(a:P,b:P){return a.x===b.x&&a.y===b.y&&a.z===b.z}
function read(c:R.Collider):Surface|undefined{
  const parent=c.parent()
  if(!c.isEnabled()||parent&&!parent.isFixed())return
  const shape=c.shape,at=c.translation(),rotation=c.rotation()
  if(shape.type===R.ShapeType.TriMesh)return {shape,at,rotation}
  // Box setters can edit dimensions without changing the JS shape identity.
  if(shape.type===R.ShapeType.Cuboid||shape.type===R.ShapeType.RoundCuboid)
    return {shape,at,rotation,extents:c.halfExtents(),
      border:shape.type===R.ShapeType.RoundCuboid?c.roundRadius():undefined}
  // Stay awake around movable equipment or unfamiliar geometry.
}

// Store the *local* broad-phase occupants, not the world's streaming epoch.
// Focus refreshes every ten ticks even when nothing around this car changed.
// This captures both the full tyre sphere footprints and the collision shell.
export class Parked{
  private surfaces=new Map<R.Collider,Surface>()
  private center:P
  private extent:P
  private position:P
  private yaw:number
  private pitch:number
  private roll:number
  private seen=0
  private constructor(private g:Ground,c:Motor){
    const {x,y,z,yaw,pitch,roll}=c
    this.position={x,y,z};this.yaw=yaw;this.pitch=pitch;this.roll=roll
    let w=c.dims.width/2,l=c.dims.length/2,low=y
    for(const p of c.axles.patches){
      w=Math.max(w,Math.abs(p.x)+p.radius)
      l=Math.max(l,Math.abs(p.z)+p.radius)
      low=Math.min(low,p.bottom)
    }
    const high=y+c.centre+c.shape.halfExtents.y+c.shape.borderRadius
    const cs=Math.abs(Math.cos(yaw)),sn=Math.abs(Math.sin(yaw))
    this.center={x,y:(high+low)/2,z}
    this.extent={x:cs*w+sn*l+.05,y:(high-low)/2+.14,z:sn*w+cs*l+.05}
  }
  static capture(g:Ground,c:Motor){
    const p=new Parked(g,c)
    if(g.world.intersectionWithShape({x:c.x,y:c.y+c.centre,z:c.z},rot(c.yaw),c.shape))return
    let valid=true
    g.world.collidersWithAabbIntersectingAabb(p.center,p.extent,col=>{
      const shape=col&&read(col)
      if(!shape){valid=false;return false}
      p.surfaces.set(col,shape)
      return true
    })
    if(!valid||!p.surfaces.size)return
    // Only integration noise remains. Preserve measured contact, load,
    // alignment, spin and suspension travel exactly as the last solver left them.
    c.vy=c.axles.pitchRate=c.axles.rollRate=0
    return p
  }
  private check=(col:R.Collider)=>{
    this.seen++
    const s=this.surfaces.get(col)
    if(!s||!col.isValid()||!col.isEnabled()||s.shape!==col.shape||
       !same(s.at,col.translation())||
       s.extents&&!same(s.extents,col.halfExtents())||
       s.border!==undefined&&s.border!==col.roundRadius()){this.seen=-1;return false}
    const q=col.rotation()
    if(q.w!==s.rotation.w||!same(q,s.rotation)){this.seen=-1;return false}
    return true
  }
  unchanged(g:Ground,c:Motor){
    if(g!==this.g||!same(c,this.position)||c.yaw!==this.yaw||c.pitch!==this.pitch||
       c.roll!==this.roll||c.vy||c.axles.pitchRate||c.axles.rollRate||!still(c))return false
    this.seen=0
    g.world.collidersWithAabbIntersectingAabb(this.center,this.extent,this.check)
    return this.seen===this.surfaces.size
  }
}
