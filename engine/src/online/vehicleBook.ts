// SPDX-License-Identifier: MIT
import type {BinSample,RoomActor,RoomVehicle,VehiclePose} from './types'
import {seatsFor} from './vehicleSeats'
import {boardRange,mountPoint,seatPoint,validVehicle} from './vehicles'
import {dist,wave} from '../kernel/math'
import {BinBook} from './binBook'

/** Room-local ownership. A released seat is immediately reusable. Stable
 * indices keep other passengers in place when a passenger in front leaves. */
export class VehicleBook{
  private active=new Map<string,RoomVehicle>()
  private gaze=new Map<string,number>()
  readonly bins:BinBook
  constructor(private actors:Map<string,RoomActor>){this.bins=new BinBook(actors)}
  list(){return this.active.size?[...this.active.values()]:undefined}
  get(id:string){return this.active.get(id)}
  passenger(id:string){
    if(this.bins.seat(id))return true
    for(const v of this.active.values())if(v.passengers.includes(id))return true
    return false
  }
  // Head turns are relative to the chassis. The sender cannot supply
  // another occupant's identity or ever change the wheel heading here.
  glance(id:string,turn:number){
    if(!Number.isFinite(turn)||Math.abs(turn)>1.4)return
    if(this.bins.glance(id,turn))return
    const v=this.active.get(id)??[...this.active.values()].find(row=>row.passengers.includes(id))
    if(!v)return
    this.gaze.set(id,turn)
    this.actors.get(id)!.yaw=wave(v.yaw+turn)
  }
  private heading(v:RoomVehicle,id:string){
    const turn=this.gaze.get(id)
    return turn?wave(v.yaw+turn):v.yaw
  }
  private follow(v:RoomVehicle){
    const seats=seatsFor(v.id)!
    for(let slot=0;slot<v.passengers.length;slot++){
      const who=this.actors.get(v.passengers[slot])
      if(!who)continue
      who.p=seatPoint(v,seats.passengers[slot])
      who.mode='ride';who.yaw=this.heading(v,who.id);who.speed=Math.abs(v.speed)
    }
  }
  private free(v:RoomVehicle,slot:number){
    const who=this.actors.get(v.passengers[slot])
    if(who){
      this.gaze.delete(who.id)
      who.p=mountPoint(v,seatsFor(v.id)!.exits[slot])
      who.speed=0;who.mode='foot';who.yaw=v.yaw
    }
    v.passengers[slot]=''
    while(v.passengers.at(-1)==='')v.passengers.pop()
  }
  board(id:string,driver:string,vehicle:string){
    const who=this.actors.get(id),v=this.active.get(driver)
    if(!v||v.id!==vehicle||!who||who.mode!=='foot'||id===driver||this.active.has(id)||this.passenger(id))return false
    const slot=boardRange(v,who.p,Math.min(1.8,Math.abs(v.speed)*.17))?.slot
    if(slot===undefined||slot<0)return false
    this.bins.detach(id)
    while(v.passengers.length<=slot)v.passengers.push('')
    v.passengers[slot]=id
    this.follow(v)
    return true
  }
  alight(id:string){
    if(this.bins.leave(id))return true
    for(const v of this.active.values()){
      const slot=v.passengers.indexOf(id)
      if(slot>=0){this.free(v,slot);return true}
    }
    return false
  }
  stop(id:string){
    this.bins.stop(id)
    const v=this.active.get(id)
    if(!v)return
    v.speed=0
    this.follow(v)
  }
  release(id:string,recovering=false){
    this.gaze.delete(id)
    this.alight(id)
    if(!recovering)this.bins.detach(id)
    const v=this.active.get(id)
    if(!v)return
    for(let i=v.passengers.length-1;i>=0;i--)this.free(v,i)
    this.active.delete(id)
  }
  drive(who:RoomActor,pose?:VehiclePose,samples?:BinSample[]){
    const id=who.id,previous=this.active.get(id)
    if(who!==this.actors.get(id)||this.passenger(id)||pose&&(who.mode!=='ride'||!validVehicle(pose)))return false
    const parked=this.bins.parked(id)
    if(!pose){
      if(previous||parked)this.release(id,this.bins.recover(who,previous,samples))
      return true
    }
    if(previous&&previous.id!==pose.id)this.release(id)
    if(parked){
      if(parked.parked!.id===pose.id&&dist(parked.parked!.p,pose.p)<3&&samples?.some(r=>r[8]))delete parked.parked
      else this.bins.detach(id)
    }
    const seats=seatsFor(pose.id)
    // Bound the vehicle to the driver's actual pose. A duplicate claim
    // loses to the driver who first occupied that physical campus vehicle.
    if(!seats||dist(who.p,seatPoint(pose,seats.driver))>3||
       this.bins.list()?.some(b=>b.parked?.id===pose.id&&b.driver!==id)||
       [...this.active.values()].some(v=>v.id===pose.id&&v.driver!==id)){
      if(previous||parked)this.release(id)
      who.mode='foot';who.speed=0
      return false
    }
    const {p,yaw,pitch,roll,speed,steer,travel,crank,cart}=pose
    const v:RoomVehicle={id:pose.id,driver:id,p:[...p],yaw,pitch,roll,speed,steer,travel,
      ...(crank===undefined?{}:{crank}),...(cart===undefined?{}:{cart}),
      passengers:previous?.id===pose.id?previous.passengers:[]}
    this.active.set(id,v)
    who.yaw=this.heading(v,id)
    this.follow(v)
    return true
  }
}
