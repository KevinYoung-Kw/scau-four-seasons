// SPDX-License-Identifier: MIT
import type {Vec} from '../../src/content/schema'
import type {World} from '../../src/kernel/world'
import type {Drop,Network} from './lanes'
import {clamp,delta,look,mul,norm,plane,vadd} from '../../src/kernel/math'

export type AirRoute={from:Vec;to:Vec;axis:Vec;seconds:number;release:number;yaw:number}
export const autoOpen=78

// Clip a chord through the chosen landmark against the actual terrain extent.
// Always approach from the longer end, leaving enough room to glide.
export function itinerary(net:Network,drop:Drop,rand:()=>number):AirRoute{
  const [x,z,w,h]=net.data.area
  const axis:Vec=[1,0,(rand()<.5?-1:1)*(.18+.27*rand())]
  const offset=mul(axis,1/norm(axis))
  function length(dx:number,dz:number){
    return Math.min(((dx>0?x+w-17:x+17)-drop.p[0])/dx,((dz>0?z+h-17:z+17)-drop.p[2])/dz)
  }
  let run=length(-offset[0],-offset[2]),out=length(offset[0],offset[2])
  if(run<out){
    ;[run,out]=[out,run]
    offset[0]*=-1;offset[2]*=-1
  }
  const from=vadd(drop.p,offset,-run),to=vadd(drop.p,offset,out)
  from[1]=to[1]=210
  // Start inside the aerial atlas, with enough time for a manual jump.
  // Keep the whole chord flyable even for western and eastern landmarks.
  const lead=Math.min(run-235,Math.max(0,Math.min(375,run*.205)))
  const entry=vadd(from,offset,Math.max(0,lead))
  const distance=plane(entry,to),speed=Math.max(79,distance/23)
  return {from:entry,to,yaw:look(entry,to),axis:offset,seconds:distance/speed,release:Math.max(.1,(plane(entry,drop.p)-105)/speed)}
}
export function along(line:AirRoute,seconds:number){
  return vadd(line.from,delta(line.to,line.from),seconds/line.seconds)
}
export function groundAt(w:World,[x,,z]:Vec){
  const nav=w.space.navigation.outdoor!
  return nav.surfaceAt(x,z)
}
export function landingAt(w:World,net:Network,x:number,z:number):Drop|undefined{
  const road=w.space.navigation.outdoor!,g=road.roads
  const [left,top,width,height]=net.data.area
  const pin:Vec=[clamp(x,left+38,left+width-38),0,clamp(z,top+38,top+height-38)]
  const clear=(p:Vec)=>{
    if(!road.parking(p))return false
    const q:Vec=[p[0],p[1]+.075,p[2]]
    const from:Vec=[p[0],p[1]+1.6,p[2]],to:Vec=[p[0],p[1]+56,p[2]]
    if(road.data.cover?.cast(from,to)||road.data.isWet(p[0],p[2]))return false
    const physics=w.physics
    physics.ensure(q)
    return !!physics.support(q,.35,.45,['player'])&&physics.canStand(q,undefined,.08)&&!physics.cast(from,to,.52,['player'])
  }
  // Check an open approach in the same walkable component. The road mask
  // includes isolated pockets, e.g. interior courts behind a closed wall.
  for(const radius of [6,26,55]){
    const here=road.nearest(pin,radius,{},clear)
    if(here<0)continue
    const p=road.point(here),hub=net.points[net.closest(p)]
    if(plane(hub,p)>180||!road.route(p,hub,{radius:4}))continue
    const q=w.physics.support([p[0],p[1]+.075,p[2]],.35,.45,['player'])
    if(!q)continue
    p[1]=q.y+.016
    return {p,label:g.district(p[0],p[2])[1]+' · 自选落点'}
  }
}
