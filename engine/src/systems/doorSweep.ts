// SPDX-License-Identifier: MIT
import R from '@dimforge/rapier3d-compat'
import type {Entity,Vec,Quat} from '../content/schema'
import type {Physics} from '../kernel/physics'
import {RADIUS,type Vehicle} from '../kernel/protocol'
import {vadd} from '../kernel/math'
import {toVehicle,vehicleQ} from './riding'
type Hinge=NonNullable<NonNullable<NonNullable<Entity['ride']>['cabin']>['door']>
type Pose=Pick<Vehicle,'yaw'|'pitch'|'roll'>

export function openingFits(door:Hinge,fraction:number){
  const a=door.yaw*fraction,r=door.tip[2]-door.hinge[2],camber=door.tip[0]-door.hinge[0]
  // Clear width perpendicular to the side, measured at the trailing edge,
  // less the thickness of the closed frame and the inside trim.
  return r*Math.sin(a)+camber*(Math.cos(a)-1)-.18>=2*RADIUS+.025
}
function rotateLocal([x,y,z,w]:Quat,angle:number):Quat{
  const s=Math.sin(angle*.5),c=Math.cos(angle*.5)
  return [x*c-z*s,y*c+w*s,z*c+x*s,w*c-y*s]
}

/** Bound each arc segment with an oriented box widened by the half-step
 * travel of the furthest corner. Test the volume of the door leaf, not
 * just a single ray through its tip. The car may be pitched and banked. */
export function doorRange(p:Pick<Physics,'blocked'>,e:Entity,foot:Vec,v:Pose,side:number){
  const door=e.ride?.cabin?.door
  if(!door||e.body?.shape!=='box')return 1
  const {tip,hinge,yaw}=door
  const dx=tip[0]-hinge[0],dz=tip[2]-hinge[2]
  const initial=Math.atan2(dx,dz),length=Math.hypot(dx,dz)
  const count=Math.ceil(yaw*length/.145),arc=yaw/count
  const margin=(length+.02)*Math.sin(.5*arc)
  const lower=door.span?.[0]??Math.max(.13,hinge[1]-.253)
  const upper=door.span?.[1]??Math.max(lower+.23,e.body.size[1]-.15)
  const shape=new R.Cuboid(.086+margin,(upper-lower)*.5,length*.5+.028)
  const base=vehicleQ(v.yaw,v.pitch,v.roll),ignore=['player',e.id]
  for(let i=0;i<count;i++){
    const angle=(initial+arc*(i+.5))*side
    const local:Vec=[side*hinge[0]+.5*length*Math.sin(angle),(upper+lower)/2,hinge[2]+.5*length*Math.cos(angle)]
    const at=vadd(foot,toVehicle(local,v.yaw,v.pitch,v.roll))
    if(p.blocked(at,shape,ignore,rotateLocal(base,angle)))return openingFits(door,i/count)?i/count:0
  }
  return 1
}
