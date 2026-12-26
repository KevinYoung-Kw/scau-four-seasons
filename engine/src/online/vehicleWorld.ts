// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
import type {World} from '../kernel/world'
import {rest,type Actor,type Save,type Vehicle} from '../kernel/protocol'
import {face} from '../systems/facing'
import {dist,zero,vadd} from '../kernel/math'
import {vehicleBody,vehicleQ} from '../systems/riding'
import type {RoomActor,RoomVehicle} from './types'
import {mountPoint,seatPoint} from './vehicles'
import {seatsFor} from './vehicleSeats'

type Borrowed={
  vehicle:Vehicle
  body:Save['objects'][string]
  parked?:Vec
  last?:RoomVehicle
}
type Seat={id:string;p:Vec;yaw:number;eye:Vec}
export type Trip={id:string;driver:string;slot:number}

/** Ride on a real campus collider. A mirror borrows the already-authored
 * Rapier body instead of drawing a second car over the parked one. It
 * never copies an online driver's state into the solo save or inventory. */
export class VehicleWorld{
  readonly ids=new Set<string>()
  private borrowed=new Map<string,Borrowed>()
  private entry?:{p:Vec;grounded:boolean}
  generation=0
  seat?:Seat
  trip?:Trip
  constructor(readonly w:World){
    this.w.guestFleet=this
  }
  accepts(id:string){
    const {w}=this,a=w.actor
    return !!w.defs.get(id)?.ride&&!!w.state.vehicles[id]&&!w.physics.stored.has(id)&&
      a.riding!==id&&a.seated?.host!==id&&a.transition?.host!==id&&a.righting?.id!==id
  }
  apply(v:RoomVehicle){
    const {id}=v,{w}=this
    if(!this.accepts(id))return false
    const e=w.defs.get(id)!,p=w.physics
    let saved=this.borrowed.get(id)
    if(!saved){
      saved={vehicle:w.state.vehicles[id],body:p.pose(id)}
      this.borrowed.set(id,saved)
    }
    if(!this.ids.has(id)){
      const base=w.state.vehicles[id]
      if(base.fall)p.balance(e,'upright')
      // No autonomous service, local rider or coast may run this motor
      // concurrently. Keep every vehicle's own odometer & event ancestry.
      const copy={...base}
      delete copy.coast;delete copy.axles;delete copy.service;delete copy.curb
      delete copy.fall;delete copy.tail;delete copy.engine
      w.state.vehicles[id]=copy
      delete saved.parked
      this.ids.add(id)
    }
    const state=w.state.vehicles[id]
    const {yaw,pitch,roll,steer,speed,travel,crank}=v
    const before=saved.last
    if(!before||before.yaw!==yaw||before.pitch!==pitch||before.roll!==roll||
       before.p.some((n,i)=>n!==v.p[i])){
      const body=vehicleBody(v.p,e.ride!,yaw,pitch,roll)
      p.warp(id,body,vehicleQ(yaw,pitch,roll))
    }
    Object.assign(state,{yaw,pitch,roll,speed,steer,wheelTravel:travel,frontTravel:travel,support:0})
    if(crank!==undefined)state.crank=crank
    saved.last=v
    return true
  }
  /** Leave a parked, usable vehicle when a driver gets off. A later local
   * summon or mount takes normal ownership of that parked entity. */
  park(id:string){
    const {w}=this,saved=this.borrowed.get(id)
    if(!saved||!this.ids.delete(id))return
    const vehicle=w.state.vehicles[id]
    vehicle.speed=vehicle.steerRate=0
    saved.parked=w.physics.p(id)
    saved.last=undefined
  }
  private untouched(id:string,saved:Borrowed){
    const {w}=this,v=w.state.vehicles[id]
    return !saved.parked||this.accepts(id)&&!v.coast&&!v.service&&!v.fall&&dist(saved.parked,w.physics.p(id))<.01
  }
  checkParked(){
    for(const [id,saved] of this.borrowed)if(saved.parked&&!this.untouched(id,saved))this.borrowed.delete(id)
  }
  exit(v:RoomVehicle,slot:number,peers:readonly RoomActor[],self:string){
    const seats=seatsFor(v.id)!
    const [x,y,z]=seats.exits[slot]
    const phys=this.w.physics,ignore=['player',v.id]
    const start=vadd(seatPoint(v,seats.passengers[slot]),[0,.88,0])
    let falling:Vec|undefined
    const tryExit=(local:Vec)=>{
      const p=mountPoint(v,local)
      const hit=phys.support(p,.86,2.2,ignore)
      const at:Vec=[p[0],hit?hit.y+.016:p[1],p[2]]
      if(peers.some(peer=>peer.id!==self&&peer.mode!=='ride'&&dist(peer.p,at)<.72)||
        !phys.canStand(at)||phys.castCamera(start,vadd(at,[0,.88,0]),.19,ignore))return
      if(hit)return {p:at,grounded:true}
      falling??=at
    }
    // Try the real doors first, then walk the perimeter. Every candidate
    // must clear the same wall sweep, even on the far side of a long bus.
    for(const offset of [0,.78,-.78,1.56,-1.56])for(const side of [x,-x]){
      const at=tryExit([side,y,z+offset])
      if(at)return at
    }
    for(const door of seats.exits){
      const at=tryExit(door)
      if(at)return at
    }
    for(const radius of [1.45,2.35,3.25,4.25])for(let i=0;i<12;i++){
      const angle=i*Math.PI/6
      const at=tryExit([radius*Math.cos(angle),y,z+radius*Math.sin(angle)])
      if(at)return at
    }
    // An airborne jump must not send the rider back to where they
    // boarded. The ordinary character controller resolves the landing.
    if(falling)return {p:falling,grounded:false}
  }
  follow(v:RoomVehicle,slot:number){
    const {w}=this,a=w.actor
    if(!this.ids.has(v.id))return false
    if(!this.trip){
      this.entry={p:[...a.p],grounded:a.grounded}
      this.trip={id:v.id,driver:v.driver,slot}
      a.motion=rest();a.v=zero();a.grounded=true
      a.facing=face(v.yaw)
      delete a.stance;delete a.preferred;delete a.arrivalAim
      w.physics.setRiding(true,1.38)
    }
    const anchor=seatsFor(v.id)!.passengers[slot]
    const eye=mountPoint(v,[anchor[0],anchor[1]+.75,anchor[2]-.13])
    const p=seatPoint(v,anchor)
    this.seat={id:v.id,p,yaw:v.yaw,eye}
    if(dist(a.p,p)>.0001||dist(w.physics.foot(),p)>.001)w.physics.place(p)
    a.p=[...p]
    return true
  }
  drop(peers:readonly RoomActor[]=[],self=''){
    const {w,trip}=this
    if(!trip)return
    const v=this.borrowed.get(trip.id)?.last
    const at=v&&this.exit(v,trip.slot,peers,self)
    const p=at?.p??this.entry?.p??w.state.lastSafe.p
    const a=w.actor
    this.seat=undefined;this.trip=undefined;this.entry=undefined
    a.p=[...p];a.v=zero();a.grounded=at?.grounded??true;a.motion=rest()
    a.facing=face(a.yaw)
    w.physics.setRiding(false);w.physics.place(a.p)
  }
  private originalActor(a:Actor){
    if(!this.entry)return
    a.p=[...this.entry.p];a.v=zero();a.motion=rest();a.grounded=this.entry.grounded
    a.facing=face(a.yaw)
  }
  project(save:Save){
    for(const [id,saved] of this.borrowed){
      if(!this.untouched(id,saved))continue
      save.objects[id]=structuredClone(saved.body)
      save.state.vehicles[id]=structuredClone(saved.vehicle)
    }
    this.originalActor(save.state.actor)
  }
  reset(){
    this.generation++
    this.drop()
    const {w}=this,p=w.physics
    for(const [id,saved] of this.borrowed){
      if(!this.untouched(id,saved))continue
      const {body,vehicle}=saved
      w.state.vehicles[id]=vehicle
      if(vehicle.fall)p.balance(w.defs.get(id)!,vehicle.fall.phase,vehicle.steer)
      p.warp(id,body.p,body.q,body.v,body.spin,body.sleep)
    }
    this.ids.clear();this.borrowed.clear()
  }
  dispose(){
    this.reset()
    if(this.w.guestFleet===this)this.w.guestFleet=undefined
  }
}
