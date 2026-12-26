// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
import {dist,vadd} from '../kernel/math'
import {toVehicle} from '../systems/riding'
import {seatsFor} from './vehicleSeats'
import type {RoomActor,RoomVehicle,VehiclePose} from './types'

// The wire carries the signed body transform, never a mesh path, a world
// command or a claimed seat number. Both ends know the authored fleet.
const bounded=(n:unknown,max:number)=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=max
export function validVehicle(v:unknown):v is VehiclePose{
  if(!v||typeof v!=='object'||Array.isArray(v))return false
  const m=v as Partial<VehiclePose>
  return typeof m.id==='string'&&m.id.length<=100&&!!seatsFor(m.id)&&
    Array.isArray(m.p)&&m.p.length===3&&[0,1,2].every(i=>bounded(m.p?.[i],5000))&&
    bounded(m.yaw,3.143)&&bounded(m.pitch,3.143)&&bounded(m.roll,3.143)&&
    bounded(m.speed,300)&&bounded(m.steer,2)&&bounded(m.travel,10000)&&
    (m.crank===undefined||bounded(m.crank,3.143))&&
    (m.cart===undefined||typeof m.cart==='boolean'&&m.id==='fleet.cart')
}
export function validFleet(vehicles:unknown,actors:RoomActor[],playing?:readonly string[]){
  if(vehicles===undefined)return true
  if(!Array.isArray(vehicles)||vehicles.length>6)return false
  const ids=new Set<string>(),occupied=new Set<string>()
  for(const row of vehicles){
    if(!validVehicle(row)||ids.has(row.id))return false
    const v=row as RoomVehicle
    const seats=seatsFor(v.id)!
    if(!v.driver||!Array.isArray(v.passengers)||v.passengers.length>seats.passengers.length)return false
    ids.add(v.id)
    for(const id of [v.driver,...v.passengers]){
      if(id==='')continue
      if(typeof id!=='string'||occupied.has(id)||playing?.includes(id)||!actors.some(a=>a?.id===id&&a.mode==='ride'&&!a.bot))return false
      occupied.add(id)
    }
  }
  return true
}
export function mountPoint(v:VehiclePose,local:Vec):Vec{
  return vadd(v.p,toVehicle(local,v.yaw,v.pitch,v.roll))
}
export function seatPoint(v:VehiclePose,local:Vec):Vec{
  return mountPoint(v,[local[0],0,local[2]])
}
export function passengerOf(vehicles:readonly RoomVehicle[]|undefined,id:string){
  if(!id)return
  for(const v of vehicles??[]){
    const slot=v.passengers.indexOf(id)
    if(slot>=0)return {v,slot}
  }
}
/** A nearby passenger can approach from either side. In a long bus the
 * passenger's door can be a long way from the assigned place. */
export function boardRange(v:RoomVehicle,p:Vec,grace=0){
  const seats=seatsFor(v.id)
  if(!seats||!seats.passengers.length)return
  let nearest=Infinity,free=Infinity,slot=-1
  for(let i=0;i<seats.passengers.length;i++){
    const door=seats.exits[i]
    const targets=[seatPoint(v,seats.passengers[i]),mountPoint(v,door),mountPoint(v,[-door[0],door[1],door[2]])]
    for(const t of targets){
      if(Math.abs(p[1]-t[1])>1.65)continue
      const gap=dist(p,t)
      nearest=Math.min(nearest,gap)
      if(!v.passengers[i]&&gap<free){free=gap;slot=i}
    }
  }
  if(nearest>2.15+grace)return
  return {slot,distance:nearest}
}
