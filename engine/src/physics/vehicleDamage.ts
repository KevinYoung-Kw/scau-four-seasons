// SPDX-License-Identifier: MIT
import type {Entity,Vec} from '../content/schema'
import type {Vehicle} from '../kernel/protocol'
import {clamp,delta,dot,forward,right} from '../kernel/math'

// Permanent crush at three stations per face, in order front, rear, left,
// right. End stations run left to right, side stations rear to front.
// One bounded record per damaged chassis, never a history of contacts.
export const damageCells=12
export const damageFaces=['front','rear','left','right'] as const
export const damageLevels=['minor','moderate','heavy'] as const
export const peakDamage=(v:Pick<Vehicle,'damage'>)=>v.damage?Math.max(...v.damage):0
export const damageLevel=(peak:number)=>damageLevels[peak>=168?2:peak>=72?1:0]
export function validDamage(d:unknown):d is number[]{
  if(!Array.isArray(d)||d.length!==damageCells)return false
  for(let i=0;i<damageCells;i++)if(!Number.isInteger(d[i])||d[i]<0||d[i]>255)return false
  return true
}

/** out points from the vehicle into the obstacle. Use normal delta-v
 * (impulse / mass), so brushing a wall at high road speed stays cheap. */
export function crush(e:Entity,v:Vehicle,centre:Vec,out:Vec,dv:number,at?:Vec){
  if(e.body?.shape!=='box'||!e.ride||!Number.isFinite(dv)||dv<=1.45)return
  const [width,,length]=e.body.size,r=right(v.yaw),f=forward(v.yaw)
  const x=dot(out,r),z=dot(out,f),side=Math.abs(x)>Math.abs(z)
  if(!Number.isFinite(x+z)||Math.max(Math.abs(x),Math.abs(z))<.32)return
  const face=side?(x<0?6:9):(z>0?0:3)
  const span=side?length:width
  const offset=at?clamp(2*dot(delta(at,centre),side?f:r)/span,-1,1):0
  if(!Number.isFinite(offset))return
  // A short fork reaches its available stroke sooner than a passenger
  // cell. Plastic work uses up the remaining stroke, never straightens it.
  const full=e.ride.cart?4:e.ride.cabin?15:7.5
  const load=clamp((dv-1.45)/full)
  if(load<.006)return
  const previous=peakDamage(v)
  const bend=v.damage?.slice()??Array<number>(damageCells).fill(0)
  let changed=false
  for(let i=0;i<3;i++){
    const distance=Math.abs(i-1-offset)
    const spread=side?.14:.3
    const work=load*(spread+(1-spread)*Math.max(0,1-distance*.68))
    const k=face+i
    const added=Math.round((255-bend[k])*work)
    if(added){bend[k]+=added;changed=true}
  }
  // A saturated panel must not emit another event or dirty parked GPU data.
  if(!changed)return
  v.damage=bend
  const peak=peakDamage(v)
  return {face:damageFaces[face/3],deltaV:dv,previous,peak,level:damageLevel(peak)}
}

// Rolling losses reduce drive under load. Preserve service braking and
// reverse authority, even at maximum damage.
export function driveEfficiency(v:Vehicle){
  const a=v.damage
  if(!a)return 1
  const axle=Math.max(a[0],a[2],a[3],a[5],a[6],a[8],a[9],a[11])
  return 1-(axle*.34+Math.max(a[1],a[4])*.15)/255
}

// Keep the same crawl torque for contact release as an undamaged chassis.
// Apply the loss smoothly as the wheels start rolling, by motor-assist speed.
export function rollingEfficiency(v:Vehicle){
  if(!v.damage||v.speed<=.6)return 1
  const t=clamp((v.speed-.6)/(1.65-.6))
  return 1-(1-driveEfficiency(v))*t*t*(3-2*t)
}
