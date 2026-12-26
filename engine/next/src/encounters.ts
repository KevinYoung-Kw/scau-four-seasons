// SPDX-License-Identifier: MIT
// Keep the existing resident, route, controller and renderer. A greeting
// is a single observation of a raised hand, never a conversation request.
import type {World} from '../../src/kernel/world'
import {HZ} from '../../src/kernel/protocol'
import {look,wave} from '../../src/kernel/math'
import {lookAtPlayer,notices} from '../../src/systems/community/motion'
import type {Game} from './sim'

export function encounters(w:World){
 let raised=false
 return (s:Game)=>{
   const a=s.p
   if(a.wave<.18){raised=false;return}
   if(raised||a.wave>.62)return
   raised=true
   const q=w.state.social
   if(!q||w.actor.held||s.onBoard||a.climb||a.seat||!a.grounded||a.carry||a.kick||q.reply||q.match||q.intro)return
   const id=lookAtPlayer(w,q.people)
   if(!id||!w.society.active(id))return
   const m=q.people[id],tick=w.state.tick
   if(m.retreat||m.lace||m.approach||m.jump||m.handling||m.heard||m.intent==='yield'||
      m.wave!==undefined&&tick-m.wave<3*HZ)return
   // Both people must be able to see each other. The orbit camera has
   // no authority to make a pedestrian wave through a wall or backwards.
   if(Math.cos(look(w.actor.p,m.p)-(w.actor.facing?.yaw??w.actor.yaw))<.29||
      Math.cos(wave(look(m.p,w.actor.p)-m.yaw-(m.headYaw??0)))<.12||
      !notices(w,id,m,'player',w.actor.p,1.42-.30*a.crouch))return
   m.wave=tick
 }
}

export function traffic(s:Game){
 const c=s.car
 if(Math.abs(c.speed)<1.5)return
 return {id:s.vehicleId??'player',p:[c.x,c.y,c.z] as [number,number,number],
   speed:c.speed,yaw:wave(c.yaw+Math.PI),width:c.dims.width,length:c.dims.length}
}
