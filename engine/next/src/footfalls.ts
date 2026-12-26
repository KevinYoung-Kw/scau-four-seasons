// SPDX-License-Identifier: MIT
import type {World} from '../../src/kernel/world'
import {off} from './ground'
import {step} from './drive'
import type {Person} from './sim'

/** Called at touchdown in Game.step, while the host still retains the
 * previous root. Stride pins are world-space contacts, not ankle offsets. */
export function reportFootfall(w:World,a:Person,foot:number){
  if(a.id||a.seat||a.sit||a.kick||foot!==0&&foot!==1)return
  const pin=a.stride.feet[foot],t=a.climb
  if(t?t.landing||t.reversing:!a.grounded||!pin.valid||!pin.locked)return
  // Low-step soles use the landing pose from scramble.ts. At touchdown
  // the root is still in transit, so a ray below it can hit the lower road.
  const shoe=t?off(t.to,t.angle,foot?-.081:.081,foot?-.076:-.14):pin
  const dx=a.x-w.actor.p[0],dz=a.z-w.actor.p[2],d=Math.hypot(dx,dz)
  // Boarding can walk along a curve with zero stick velocity. Project the
  // actual displacement, retaining the solver's measured horizontal speed.
  const rate=t?1/step:d>1e-6?a.speed/d:0
  w.movementFootstep(foot?'right':'left',[shoe.x,t?t.to.y:pin.y,shoe.z],
    [dx*rate,0,dz*rate],a.yaw+Math.PI,a.turn)
}
