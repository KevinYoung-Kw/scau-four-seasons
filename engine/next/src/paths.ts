// SPDX-License-Identifier: MIT
// Detour owns route construction. The walker owns the current target and
// checks the next segment against the latest body sweep and support data.
// References for following a moving corridor and validating shortcuts:
// https://github.com/recastnavigation/recastnavigation/blob/6dc1667f580357e8a2154c28b7867bea7e8ad3a7/DetourCrowd/Source/DetourPathCorridor.cpp
// https://github.com/OpenMW/openmw/blob/master/apps/openmw/mwmechanics/pathfinding.cpp#L282-L318
import type {Point} from './mind'

export type RouteInput={
  time:number
  me:Point & {y:number}
  clear:(from:Point,to:Point)=>boolean
  scanFloor?:(p:Point,nearY:number)=>number
  path?:(start:Point & {y:number},end:Point)=>Point[]
  car?:Point & {yaw:number,speed:number,mount?:{width:number,length:number}}
}
export type RouteStep={state:'direct'|'detour'|'local'|'blocked',via?:Point}
const distance=(a:Point,b:Point)=>Math.hypot(b.x-a.x,b.z-a.z)
const copy=({x,z}:Point)=>({x,z})

// A stopped car can close a passage between two navmesh updates. Query the
// swept segment against its expanded footprint until the new mesh is ready.
function crossesCar(a:Point,b:Point,c:NonNullable<RouteInput['car']>){
  if(Math.abs(c.speed)>.45)return false
  const sn=Math.sin(c.yaw),cs=Math.cos(c.yaw)
  const x=a.x-c.x,z=a.z-c.z,u=x*cs-z*sn,v=x*sn+z*cs
  const dx=b.x-a.x,dz=b.z-a.z
  let enter=0,exit=1
  function slab(at:number,d:number,r:number){
    if(Math.abs(d)<1e-8)return Math.abs(at)<=r
    const m=(-r-at)/d,n=(r-at)/d
    enter=Math.max(enter,Math.min(m,n))
    exit=Math.min(exit,Math.max(m,n))
    return enter<=exit
  }
  return slab(u,dx*cs-dz*sn,c.mount?c.mount.width/2+.202:1.22)&&slab(v,dx*sn+dz*cs,c.mount?c.mount.length/2+.217:2.73)
}

/** Only walk as far as the current support window verifies. Repeat from
 * the actual body position on every decision, including a local sidestep. */
export function walkHeight(s:RouteInput,a:Point,y:number,b:Point){
  if(s.car&&crossesCar(a,b,s.car)||!s.clear(a,b))return -Infinity
  if(!s.scanFloor)return y
  const d=distance(a,b),span=Math.min(d,6),samples=Math.ceil(span/.32)
  for(let i=1;i<=samples;i++){
    const t=span*i/(samples*d)
    const h=s.scanFloor({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t},y)
    if(!Number.isFinite(h)||h-y>.282||h-y<-.285)return -Infinity
    y=h
  }
  return y
}

export class ShortPath {
  private target?:Point
  private corners:Point[]=[]
  private retry=-1
  reset(){this.target=undefined;this.corners=[];this.retry=-1}
  private visible(s:RouteInput){
    // Do not steer back to an earlier corner after avoiding another walker.
    while(this.corners.length&&distance(this.corners[0],s.me)<.09)this.corners.shift()
    for(let i=Math.min(4,this.corners.length-1);i>=0;i--){
      const via=this.corners[i]
      if(Number.isFinite(walkHeight(s,s.me,s.me.y,via))){
        if(i)this.corners.splice(0,i)
        return via
      }
    }
  }
  next(s:RouteInput,goal:Point):RouteStep{
    const a=s.me
    if(Number.isFinite(walkHeight(s,a,a.y,goal))){
      if(this.target)this.reset()
      return {state:'direct',via:goal}
    }
    if(!s.path)return {state:'local',via:goal}
    if(!this.target||distance(this.target,goal)>.65){
      this.reset();this.target=copy(goal)
    }
    if(this.corners.length){
      const via=this.visible(s)
      if(via)return {state:'detour',via}
      // The cached leg is occupied. Never continue on stale geometry.
      this.corners=[]
    }
    if(s.time>=this.retry){
      const corners=s.path({...copy(a),y:a.y},copy(goal))
      this.corners=corners.filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.z)).map(copy)
      const via=this.visible(s)
      if(via)return {state:'detour',via}
      this.corners=[]
      this.retry=s.time+.4
    }
    return {state:'blocked'}
  }
}
