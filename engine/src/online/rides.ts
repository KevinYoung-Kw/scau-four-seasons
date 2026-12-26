// SPDX-License-Identifier: MIT
import {clamp,dist,vadd,wave} from '../kernel/math'
import type {World} from '../kernel/world'
import type {View} from '../view/scene'
import type {AvatarFrame} from '../view/avatar'
import type {CampusLink} from './link'
import {roomDelayMs} from './timeline'
import {peerLook} from './peers'
import type {RoomFrame,RoomVehicle} from './types'
import {seatPose} from './vehiclePose'
import {seatsFor} from './vehicleSeats'
import {boardRange,passengerOf} from './vehicles'
import {drivenPose,VehicleTrack} from './vehicleTrack'
import {VehicleWorld} from './vehicleWorld'
import {VehicleTrim} from './vehicleTrim'

type Request={id:string;driver:string;at:number}

/** One vehicle sample for the body, all seated people and the local camera.
 * Seat ownership is acknowledged by the room, never guessed by the HUD. */
export class RoomRides{
  private tracks=new Map<string,VehicleTrack>()
  private shown=new Map<string,RoomVehicle>()
  private trimmed=new Set<string>()
  private trim=new VehicleTrim()
  private bodies:VehicleWorld
  private frame?:RoomFrame
  private request?:Request
  private leaving?:Request
  private releaseAt=0
  private clash?:string
  private generation=0
  private look={angle:0,at:0,key:''}
  private lastSeat?:ReturnType<typeof passengerOf>
  constructor(private w:World,private view:View,private link:CampusLink,
    private emitPose:()=>void,private tell:(message:string)=>void){
    this.bodies=new VehicleWorld(w)
  }
  get passenger(){return this.bodies.trip}
  private available(){
    const {w}=this,a=w.actor,s=w.state
    return !a.riding&&!a.seated&&!a.held&&!a.loading&&!a.transition&&!a.tether&&!a.flight&&!a.righting&&
      !a.water?.swimming&&!w.movement&&!s.football&&!s.training&&!s.badminton&&!s.social?.intro&&!s.social?.match&&
      !this.view.journey.pending&&!this.view.transit?.active
  }
  private nearest(){
    if(!this.link.sharedVehicles||!this.available())return
    const {p}=this.w.actor
    let chosen:{v:RoomVehicle;distance:number;slot:number}|undefined
    for(const v of this.shown.values()){
      if(v.driver===this.link.id||this.frame?.missing?.includes(v.driver)||!this.bodies.ids.has(v.id))continue
      const range=boardRange(v,p)
      if(!range||chosen&&(chosen.slot>=0&&range.slot<0||(range.slot<0)===(chosen.slot<0)&&chosen.distance<=range.distance))continue
      chosen={v,...range}
    }
    return chosen
  }
  get hint(){
    if(this.passenger)return {text:'下车',seated:true}
    const near=this.nearest()
    if(!near||near.slot<0)return
    const {v}=near
    return {text:seatsFor(v.id)?.kind==='bike'?'坐后座':'乘坐',seated:false}
  }
  private alight(v:Pick<RoomVehicle,'id'|'driver'>,now:number){
    this.leaving={id:v.id,driver:v.driver,at:now}
    this.request=this.lastSeat=undefined
    this.bodies.drop(this.frame?.actors,this.link.id)
    if(this.link.send({op:'alight'}))this.releaseAt=now
    this.emitPose()
  }
  interact(){
    const now=performance.now()
    if(this.passenger){this.alight(this.passenger,now);return true}
    if(this.w.actor.riding&&!this.w.actor.transition){
      this.w.request({type:'dismount'})
      return true
    }
    if(this.request||this.leaving)return true
    const near=this.nearest()
    if(!near)return false
    if(near.slot<0){this.tell('座位已满');return true}
    const {v}=near
    if(this.w.physics.castCamera(vadd(this.w.actor.p,[0,.98,0]),vadd(v.p,[0,.92,0]),.12,['player',v.id])){
      this.tell('从车旁上车');return true
    }
    // Send the player position before the seat request, even when the
    // previous low-rate walking snapshot was still across the street.
    this.emitPose()
    if(this.link.send({op:'board',id:v.id,driver:v.driver}))this.request={id:v.id,driver:v.driver,at:now}
    else this.tell('正在恢复连接')
    return true
  }
  push(f:RoomFrame,at:number,now:number){
    this.frame=f
    const self=this.link.id
    const mine=passengerOf(f.vehicles,self)
    const trip=this.passenger
    if(trip&&(!mine||mine.v.driver!==trip.driver||mine.v.id!==trip.id||mine.slot!==trip.slot)){
      this.bodies.drop(f.actors,self)
      this.emitPose()
    }
    this.lastSeat=mine
    if(!mine)this.leaving=undefined
    if(mine){
      const req=this.request
      if(!this.passenger&&(!req||req.id!==mine.v.id||req.driver!==mine.v.driver||!this.available())){
        // A late ack after going away, loading a save or stepping off must
        // not put a person back into a vehicle without a fresh request.
        if(!this.leaving||now-this.releaseAt>450)this.alight(mine.v,now)
        this.lastSeat=undefined
      }else this.request=undefined
    }
    for(const [id] of this.tracks){
      if(f.vehicles?.some(v=>v.id===id&&v.driver!==self))continue
      this.tracks.delete(id);this.bodies.park(id)
    }
    for(const [id] of this.shown)if(!f.vehicles?.some(v=>v.id===id)){
      this.shown.delete(id)
      this.trim.reset(id);this.trimmed.delete(id)
    }
    let conflict:string|undefined
    for(const v of f.vehicles??[]){
      if(v.driver===self){this.shown.set(v.id,v);continue}
      const transfer=this.w.actor.transition
      if(this.w.actor.riding===v.id||transfer?.host===v.id){
        conflict=v.id
        if(this.clash!==v.id){
          this.tell('已经有同行在驾驶这辆车')
          if(!transfer)this.w.request({type:'dismount'})
          else if(!transfer.reversing&&(transfer.kind==='mount'||transfer.kind==='sit'))this.w.request({type:'cancel'})
        }
      }
      let track=this.tracks.get(v.id)
      if(!track){track=new VehicleTrack();this.tracks.set(v.id,track)}
      track.push(v,at)
    }
    this.clash=conflict
    this.bodies.checkParked()
    if(this.request){
      const req=this.request,v=f.vehicles?.find(x=>x.id===req.id&&x.driver===req.driver)
      const full=v&&seatsFor(v.id)!.passengers.every((_,i)=>!!v.passengers[i])
      if(!v||full||now-req.at>1400||f.missing?.includes(req.driver)){
        this.request=undefined
        this.tell(full?'座位已满':'请在车旁重新上车')
      }
    }
    this.update(now)
  }
  update(now:number){
    // Loading a save explicitly restores the local actor. A queued room
    // acknowledgement must never warp that actor back onto an old seat.
    if(this.generation!==this.bodies.generation){
      this.generation=this.bodies.generation
      const previous=this.lastSeat?.v??this.request
      if(previous)this.alight(previous,now)
    }
    if(!this.frame?.vehicles?.length){this.look.key='';return}
    for(const [id,track] of this.tracks){
      const v=track.sample(now-roomDelayMs-30)
      if(!v||!this.bodies.apply(v)){this.shown.delete(id);continue}
      this.shown.set(id,v)
    }
    const own=this.frame.vehicles.find(v=>v.driver===this.link.id)
    if(own){
      const pose=drivenPose(this.w)
      if(pose?.id===own.id)this.shown.set(own.id,{...own,...pose})
    }
    const mine=this.lastSeat
    if(mine&&!this.leaving){
      const vehicle=this.shown.get(mine.v.id)
      if(vehicle&&vehicle.driver===mine.v.driver)this.bodies.follow(vehicle,mine.slot)
    }
    const trip=this.passenger,id=trip?.id??own?.id
    const v=id&&this.shown.get(id)
    if(!v||!this.link.sharedVehicles){this.look.key='';return}
    const key=v.id+'/'+v.driver
    const angle=Math.round(clamp(wave(this.w.actor.yaw-v.yaw),-1.32,1.32)*20)/20
    if(key!==this.look.key)this.look={key,angle:0,at:0}
    if(now-this.look.at>=115&&angle!==this.look.angle&&this.link.send({op:'glance',turn:angle}))
      this.look={key,angle,at:now}
  }
  pose=(id:string,frame:AvatarFrame)=>{
    for(const v of this.shown.values()){
      const slot=v.driver===id?-1:v.passengers.indexOf(id)
      if(slot===-1&&v.driver!==id)continue
      const e=this.w.defs.get(v.id)
      if(id!==this.link.id)frame.looking=clamp(wave((frame.yaw??v.yaw)-v.yaw),-1.32,1.32)
      if(e?.ride){
        const driver=slot<0?undefined:this.frame?.actors.find(a=>a.id===v.driver)
        const look=v.driver===this.link.id?this.w.state.playerPortrait?.look:driver&&peerLook(driver)
        return seatPose(e,v,slot,frame,look)
      }
    }
  }
  local(frame:AvatarFrame){
    const trip=this.passenger,v=trip&&this.shown.get(trip.id)
    if(!v)return
    frame.looking=wave(this.w.actor.yaw-v.yaw)
    return this.pose(this.link.id,frame)
  }
  afterRig(){
    for(const id of this.trimmed){
      if(this.shown.has(id)&&this.view.bindings.get(id)?.mesh.visible)continue
      this.trim.reset(id);this.trimmed.delete(id)
    }
    for(const [id,v] of this.shown){
      const mesh=this.view.bindings.get(id)?.mesh
      if(!mesh?.visible)continue
      this.trim.update(id,mesh,v.passengers,v.driver!==this.link.id)
      this.trimmed.add(id)
    }
  }
  inspect(){
    return [...this.shown.values()].map(v=>{
      const mesh=this.view.bindings.get(v.id)?.mesh
      return {id:v.id,driver:v.driver,p:mesh?.position.toArray()??v.p,visible:!!mesh?.visible,
        aligned:!!mesh&&dist(mesh.position.toArray(),v.p)<.16}
    })
  }
  dispose(){
    this.trim.dispose();this.bodies.dispose()
    this.tracks.clear();this.shown.clear()
  }
}
