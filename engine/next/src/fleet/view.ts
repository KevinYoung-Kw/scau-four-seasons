// SPDX-License-Identifier: MIT
import {Mesh,Texture,type Group} from 'three'
import {carView} from '../carview'
import {loadMount} from './render'
import {helmetBike,inBasket,mountHelmet} from './helmet'
import type {Game} from '../sim'
import type {Mount} from './schema'

export async function vehicleView(m?:Mount){
 if(!m){
   const model=await carView()
   return {root:model.root,draw:(s:Game,first:boolean)=>{
     const c=s.car
     model.update({...c,side:1,door:Math.max(s.doors.angle(0),s.chauffeur.door),passengerDoor:Math.max(s.doors.angle(1),s.guest.door),
      rearLeft:s.doors.angle(2),rearRight:s.doors.angle(3),first})
   }}
 }
 const model=await loadMount(m),doors=m.doors.map(()=>0)
 const helmet=helmetBike(m)?mountHelmet(model.root,m):undefined
 return {root:model.root,draw:(s:Game,first:boolean)=>{
   const c=s.car
   helmet?.(inBasket.has(c)?1:s.trip?.progress??(s.ride?1:0),c.steer)
   doors.fill(0)
   for(const [i,seat] of m.seats.entries())if(seat.door!==undefined)doors[seat.door]=s.doors.angle(i)
   for(const [i,t] of [[s.seatIndex,c.door],[0,s.chauffeur.door],[1,s.guest.door]]){
     const n=m.seats[i]?.door
     if(n!==undefined)doors[n]=Math.max(doors[n],t)
   }
   if(m.kind==='cart')doors.fill(s.ride&&s.chosen===1&&!s.trip?1:doors[0])
   model.update({steer:c.steer,speed:c.speed,brake:c.brake,lights:c.lights,first,doors,crank:c.crank,wheels:c.axles.patches})
 }}
}
export function disposeVehicle(root:Group){
 root.removeFromParent()
 const released=new Set<{dispose():void}>()
 root.traverse(o=>{
   if(!(o instanceof Mesh))return
   released.add(o.geometry)
   for(const m of Array.isArray(o.material)?o.material:[o.material]){
     released.add(m)
     for(const t of Object.values(m))if(t instanceof Texture)released.add(t)
   }
 })
 for(const resource of released)resource.dispose()
}
