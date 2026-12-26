// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
import type {World} from '../kernel/world'
import {rest,type Save} from '../kernel/protocol'
import {dist,plane,vadd,zero} from '../kernel/math'
import {toVehicle} from './riding'
import {face} from './facing'
import {binFloorDepth} from './binGeometry'

type Tilt={yaw:number;pitch:number;roll:number}
type Seat={id:string;p:Vec;eye:Vec;yaw:number}
type Peer={id:string;p:Vec;mode:string}
export const binReach=1.32

// The visual shell sits a little below the conservative towing envelope.
// A rider's shoe datum and camera must turn about the same axle as the mesh.
export function binDrop({pitch,roll}:Tilt){
  const a=Math.abs(pitch)
  return (.102*Math.cos(a)+.126*Math.sin(a)-.101)*Math.cos(roll)+.006*Math.abs(Math.sin(roll))
}
export function binFloor(center:Vec,b:Tilt){
  const point=vadd(center,toVehicle([0,-binFloorDepth,0],b.yaw,b.pitch,b.roll))
  point[1]-=binDrop(b)
  return point
}

// Like a shared vehicle seat, the temporary constraint never becomes a
// player spawn point or a persistent claim in a saved game.
export class BinRide{
  seat?:Seat
  private entry?:Vec
  shared?:{
    available:(id:string)=>boolean
    occupied:(id:string)=>boolean
    interact:(id:string)=>void
    project:(save:Save)=>void
    reset:()=>void
  }
  constructor(private w:World){}
  target(){
    const w=this.w,s=w.state,a=s.actor,c=s.collection,p=w.physics
    if(!c||this.seat||w.guestFleet?.seat||w.movement||c.lifting||a.riding||a.held||a.device||
      a.loading||a.seated||a.transition||a.righting||a.tether||a.flight||a.water?.swimming||
      !a.grounded||s.football||s.badminton||s.training||s.social?.match||s.social?.intro)return
    let best=binReach,id:string|undefined
    for(const [k,b] of Object.entries(c.bins)){
      if(c.duty.includes(k)||b.down||Math.abs(b.roll)>.15||c.train.includes(k)&&
        (c.spill||!c.owner||Math.abs(s.vehicles[c.owner].speed)>.45)||this.shared&&!this.shared.available(k))continue
      const at=p.p(k),gap=plane(a.p,at)
      if(gap>best||Math.abs(b.floor-a.p[1])>.63||
        p.castCamera(vadd(a.p,[0,.96,0]),vadd(at,[0,.25,0]),.08,['player',k]))continue
      const top=vadd(binFloor(at,b),toVehicle([0,1.2,0],b.yaw,b.pitch,b.roll))
      if(p.castCamera(at,top,.18,['player',k]))continue
      best=gap;id=k
    }
    return id
  }
  use(){
    const id=this.seat?.id??this.target()
    if(!id)return false
    if(this.shared)this.shared.interact(id)
    else if(this.seat)this.leave()
    else this.enter(id)
    return true
  }
  enter(id:string){
    const w=this.w,a=w.actor
    if(this.seat||id!==this.target())return false
    this.entry=[...a.p]
    this.seat={id,p:zero(),eye:zero(),yaw:0}
    a.motion=rest();a.v=zero();a.grounded=true
    delete a.stance;delete a.preferred;delete a.arrivalAim
    w.physics.occupiedBin=id
    w.physics.setRiding(true,1.13)
    this.follow()
    a.facing=face(this.seat.yaw)
    return true
  }
  follow(){
    const seat=this.seat,w=this.w
    if(!seat)return
    const b=w.state.collection!.bins[seat.id],p=w.physics
    seat.yaw=b.yaw
    seat.p=binFloor(p.p(seat.id),b)
    seat.eye=vadd(seat.p,toVehicle([0,1.22,-.166],b.yaw,b.pitch,b.roll))
    w.actor.p=[...seat.p]
    if(dist(p.foot(),seat.p)>.0001)p.place(seat.p)
  }
  leave(force=false,peers:readonly Peer[]=[],self=''){
    const seat=this.seat,w=this.w,p=w.physics,a=w.actor
    if(!seat)return true
    const c=w.state.collection!,b=c.bins[seat.id],at=p.p(seat.id)
    const ignore=['player',seat.id]
    // Try both sides, away from the bridle, then the ends. Sweep from
    // above the rim to a standing capsule, never across a wall or peer.
    for(const radius of [.87,1.21,1.62,2.03])for(const k of [0,4,1,3,7,5,2,6]){
      const angle=b.yaw+k*Math.PI/4
      const x=at[0]+Math.cos(angle)*radius,z=at[2]-Math.sin(angle)*radius
      const ground=p.support([x,b.floor+.1,z],.49,1.1,ignore)
      if(!ground)continue
      const end:Vec=[x,ground.y+.016,z]
      if(peers.some(row=>row.id!==self&&dist(row.p,end)<.72)||!p.canStand(end)||
        p.castCamera(vadd(at,[0,.55,0]),vadd(end,[0,.94,0]),.24,ignore))continue
      this.release(end)
      return true
    }
    if(force){this.release(this.entry!);return true}
    c.notice={text:'桶旁没有空位，换个位置再出来',until:w.state.tick+180}
    return false
  }
  private release(at:Vec){
    const w=this.w,a=w.actor
    this.seat=this.entry=undefined
    w.physics.occupiedBin=undefined
    a.p=[...at];a.motion=rest();a.v=zero();a.grounded=true;a.facing=face(a.yaw)
    w.physics.setRiding(false);w.physics.place(a.p)
  }
  project(save:Save){
    if(this.entry){
      const a=save.state.actor
      a.p=[...this.entry];a.v=zero();a.motion=rest();a.grounded=true;a.facing=face(a.yaw)
    }
    this.shared?.project(save)
  }
  reset(){
    this.shared?.reset()
    this.w.physics.occupiedBin=undefined
    this.entry=this.seat=undefined
  }
}
