// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
import {clamp,plane} from '../kernel/math'
import {G} from '../kernel/protocol'
import type {BadmintonShot} from '../systems/badminton'
import {corkRadius,netHeight,shuttleDrag,speedFor} from '../systems/badmintonFlight'
import {court} from './venues'
import {attackLabel,liftLabel} from './shuttleLabels'

export type StrokeIntent={
  shot:BadmintonShot
  power:number
  aim:number // lateral in world space
  deep:number // away from the net on either half
  fast:boolean
}

// Fit a curve through contact, a point over the cord, and the intended
// landing. With drag on the horizontal speed u, u(x) = u0 exp(-k x).
// Integrating y''(x) = -g/u(x)^2 gives this estimate of the drop fraction.
// Use it only for the angle. The shared full 3-D integration fits speed,
// flies the shot and decides net/line contacts, even on a poor return.
function fall(x:number){
  const d=2*shuttleDrag*x
  return Math.expm1(d)-d
}
function through(length:number,height:number,at:number,up:number){
  const ratio=fall(at)/fall(length)
  return (up-height+(height-corkRadius)*ratio)/Math.max(.01,at-length*ratio)
}

/** A tap lifts into the midcourt. A long wind-up trades time for depth.
 * Going wide while lunging or walking backwards on a full clear can go
 * out. There is deliberately no random aim error or landing correction. */
export function planReturn(ball:Vec,feet:Vec,input:StrokeIntent,doubles:boolean){
  const {shot,power,aim,deep,fast}=input
  const h=ball[1]-court[1],d=Math.abs(ball[0]-court[0])
  const reach=clamp((plane(feet,ball)-.88)/.4),late=clamp((1.28-h)/.94)
  const strain=clamp(.68*reach+.68*late)
  const lift=shot==='clear',attack=shot==='smash'
  const block=clamp((1.52-h)/.65)
  const width=doubles?2.6:2.15
  const drift=clamp((Math.abs(aim)-.78)/.22)*(.62*late+.52*reach+(fast?.34:0))
  const z=width*aim+Math.sign(aim)*drift
  const dz=court[2]+z-ball[2]
  let depth:number
  if(lift){
    depth=2.12+4.24*power+deep*(.28+.42*power)-strain*(.46+1.2*power)
  }else if(attack){
    // Beyond two drag lengths a flat corner-to-corner drive hits the speed
    // limit. Trade depth for the requested angle before fitting the velocity.
    const range=Math.sqrt(Math.max(0,(2/shuttleDrag)**2-dz*dz))-d
    const drive=2.79+.26*d+.5*(2.32-h)-.68*strain
    const target=drive+block*(1.83+.28*d/6.7-drive)+.42*deep
    depth=Math.min(target,Math.max(1.15,range))
  }else depth=1.14+.32*deep+.84*strain
  const dx=Math.sign(court[0]-ball[0])*(d+depth)
  const length=Math.hypot(dx,dz),net=length*d/(d+depth)
  const side=ball[2]-court[2]+dz*d/(d+depth)
  const cord=netHeight(side)+corkRadius
  const gap=lift?Math.min(.28,.04+d*.25):attack?.095:.14
  const minimum=through(length,h,net,cord+gap)

  // High contacts allow a steep kill. Lower contacts flatten into a drive,
  // then a defensive block. A late, low attempt close to the net can still
  // hit the tape. A lift can open the racket face much further.
  let slope:number,limit:number,label:string
  if(lift){
    const arc=Math.max(h+.23,2.13+3.04*power+.27*(h-1.15))
    const preferred=through(length,h,length*.52,arc)
    slope=Math.min(1.54+1.12*power,Math.max(minimum,preferred))
    limit=30+23*power-10*strain
    if(minimum>preferred&&slope>0){
      // A scoop right against the tape must sacrifice range. Invert the
      // vertical drag law for a 6.8 m peak rather than adding enough speed
      // for the steep scoop to reach the back line at any cost.
      const vertical=Math.sqrt(G*Math.expm1(2*shuttleDrag*(6.8-h))/shuttleDrag)
      limit=Math.min(limit,vertical*Math.hypot(1,slope)/slope)
    }
    label=liftLabel(power)
  }else if(attack){
    slope=clamp(minimum,(.39-h)/length,.48+.24*block-.18*strain)
    limit=56-14*strain-15*late
    label=attackLabel(h)
  }else{
    slope=clamp(minimum,.015,1.02)
    limit=32
    label='吊球'
  }
  const speed=speedFor(length,h,slope,limit)
  const velocity:Vec=[speed*dx/length,speed*slope,speed*dz/length]
  return {velocity,z,label}
}
