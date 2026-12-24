// SPDX-License-Identifier: MIT
import type {Vec} from '../../content/schema'
import {clamp,delta,dot} from '../../kernel/math'
import {toVehicle} from '../../systems/riding'

/** Clearance for the lens, including its near plane, in a banked cabin's
 * oriented hull. Wheelbase alone ignores the front and rear overhangs. */
export function insideCabin(eye:Vec,center:Vec,size:Vec,v:{yaw:number;pitch:number;roll:number}){
  const rel=delta(eye,center)
  const component=(unit:Vec)=>Math.abs(dot(rel,toVehicle(unit,v.yaw,v.pitch,v.roll)))
  return component([0,0,1])<size[2]*.5+.16&&component([1,0,0])<size[0]*.5+.16&&
    component([0,1,0])<size[1]*.5+.16
}

/** A loading canopy can intercept the follow arm before it leaves the
 * cargo box. Raise the arm on that side of the obstruction, retaining
 * the player's heading. Release the lift more slowly than it comes in. */
export function roofLift(size:Vec,rise:number,clearance:number,pitch:number,previous:number,dt:number){
  if(rise<.42||pitch>.18)return 0
  const length=size[2]*.5
  const tight=clamp((length+3.25-clearance)/2.65)
  const steep=Math.min(1.03,Math.atan2(rise+2.14,Math.max(2.25,length)))
  const demand=Math.max(0,steep+pitch)*tight*tight*(3-2*tight)
  const lift=Math.max(demand,previous*Math.exp(-6.5*dt))
  return lift<.002?0:Math.min(lift,Math.max(0,pitch+1.12))
}
