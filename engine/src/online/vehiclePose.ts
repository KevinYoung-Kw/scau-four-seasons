// SPDX-License-Identifier: MIT
import {Object3D,Vector3} from 'three'
import {basePortrait,looks} from '../content/portrait'
import type {Entity,Vec} from '../content/schema'
import {clamp,delta,dist,mul} from '../kernel/math'
import type {CartSeat} from '../kernel/protocol'
import {pilot,pilotLocal,rimHandoff} from '../systems/cabin'
import {forkPoint,pedalPose} from '../systems/riding'
import {handwheel} from '../systems/steering'
import type {AvatarFrame} from '../view/avatar'
import {cabinRim} from '../view/avatar/rim'
import {cartContact} from '../view/vehicle/cart'
import type {RoomVehicle} from './types'
import {seatsFor} from './vehicleSeats'
import {mountPoint,seatPoint} from './vehicles'

type Spec=NonNullable<Entity['ride']>
type Ride=NonNullable<AvatarFrame['ride']>
// No geometry is needed for a peer. The fallback rim uses the authored
// radius and the yoke's own depth. In this frame the two rotations cancel.
const cabinFrame=new Object3D()
function controls(s:Spec,v:RoomVehicle,weight:number):Ride{
  const cab=s.cabin,pivot=s.steeringPivot
  const origin:Vec=cab?pilotLocal(s):[0,0,0]
  const local=(p:Vec)=>delta(p,origin)
  const mirror=([x,y,z]:Vec):Vec=>[2*origin[0]-x,y,z]
  const rim=cab&&!cab.trike&&pivot?cabinRim(cabinFrame,cabinFrame.quaternion,
    new Vector3(...s.steeringAxis).normalize(),local(pivot),dist(s.grip,pivot),handwheel(s,v.steer),cab.yoke):undefined
  const handle=(side:-1|1)=>local(forkPoint(s,side<0?mirror(s.grip):s.grip,
    rim?rimHandoff(rim.turn,side,rim.yoke).turn:v.steer))
  const ride:Ride={
    seat:local(s.seat),deck:s.deck,leftGrip:handle(-1),rightGrip:handle(1),
    leftRest:local(mirror(s.foot)),rightRest:local(s.deck?.rear??s.foot),
    cabin:cab?{rim,steps:cab.steps.map(local),trike:!!cab.trike,yoke:!!cab.yoke,
      lowSeat:!!cab.door&&cab.steps.length<2}:undefined
  }
  if(s.pedals){
    // The ratchet allows the rear wheel to keep rolling with a fixed crank.
    const phase=v.crank??-v.travel/(s.wheelRadius*s.pedals.ratio)
    const l=pedalPose(s.pedals,-1,phase,weight),r=pedalPose(s.pedals,1,phase,weight)
    ride.leftRest=l.point;ride.rightRest=r.point
    ride.stroke={up:r.up,aft:r.aft,left:l.pitch,right:r.pitch,powered:v.speed>.18}
  }
  return ride
}

// The room sends the base look separately from the vehicle. Cache only
// its proportions; the driver's clothing and height do not scale the seat.
const builds=new Map<string,{inset:number;build:number}>(looks.map(look=>{
  const {bodyFrame,build}=basePortrait(look)
  return [look,{inset:1-bodyFrame,build}]
}))

// Both hands brace at the driver's waist. The second pair of shoes
// straddles the rear wheel and never follows the steering fork.
function pillion(s:Spec,seat:Vec,still:number,v:RoomVehicle,driverLook?:string):Ride{
  const [x,y,z]=seat
  // Match the driver's shift onto the supporting leg and into a turn.
  // The waist tapers from the hip to the ribs. A lower pillion reaches
  // nearer the hem, keeping the wrist on the line of the forearm.
  const turn=clamp(v.steer,-.7,.7),load=clamp(v.speed*v.speed*Math.tan(turn)/5.6,-1,1)
  const height=clamp(y+.25-s.seat[1],.14,.265)
  const reach=clamp(s.seat[2]-s.grip[2]-.6,0,.1)
  const shift=.041*still-.029*load-(height-.1)*(.24*turn+.04*load)-.18*reach*turn
  const fit=driverLook?builds.get(driverLook):undefined
  const taper=fit ? .13*(fit.build-1)-fit.inset*(.018+.08*(height-.14)) : 0
  const width=.179-.12*(height-.14)+taper
  const hand=(side:number):Vec=>[s.seat[0]-x+shift+side*width,s.seat[1]+height,s.seat[2]-z-.018]
  // On a short saddle the driver's supporting thigh passes through
  // the passenger's knee path. Sweep both shoes back over the pegs.
  const plant=still*clamp((.47-(z-s.seat[2]))/.08)
  const foot=(side:number):Vec=>[side*(.168+.084*plant),.211*(1-plant)+.04*Math.sin(plant*Math.PI),-.27+.24*plant]
  return {seat:[0,y,0],leftGrip:hand(-1),rightGrip:hand(1),leftRest:foot(-1),rightRest:foot(1)}
}

const trolley=new Object3D(),walker=new Object3D()
function cartPose(s:Spec,v:RoomVehicle,frame:AvatarFrame){
  const {yaw,pitch,roll}=v
  if(v.cart&&s.basket){
    // Only the occupied basket and accepted travel are transmitted.
    // Alternate feet in proportion to travel, including backwards travel.
    const step=v.travel/1.25,phase=v.speed<0?Math.ceil(step)-step:step-Math.floor(step)
    const stroke:CartSeat={phase,side:Math.floor(step)%2?1:-1,power:clamp(Math.abs(v.speed)),
      drag:clamp(-v.steer/.585,-1,1),brake:0,...v.speed<0&&{reverse:true}}
    const offset=pilotLocal(s,true)
    frame.action='sit'
    frame.sitting={height:s.basket.floor[1],depth:s.basket.base[1],yaw:frame.looking??0}
    frame.basketSeat={origin:mul(offset,-1),stroke}
    return {p:mountPoint(v,offset),yaw,pitch,roll}
  }
  const p=pilot(v.p,s,v)
  frame.action='free'
  // The operator stays upright while the rail pitches and banks.
  trolley.position.fromArray(v.p);trolley.rotation.set(pitch,yaw,roll,'YXZ')
  walker.position.fromArray(p);walker.rotation.set(0,yaw,0,'YXZ')
  frame.cart=cartContact(trolley,walker,s.grip,1)
  return {p,yaw,pitch:0,roll:0}
}

/** A single displayed chassis supplies both the root and the contact
 * targets. Index -1 drives, all other indices address passenger cushions. */
export function seatPose(e:Entity,v:RoomVehicle,index:number,frame:AvatarFrame,driverLook?:string):
  {p:Vec;yaw:number;pitch:number;roll:number}|undefined{
  const s=e.ride
  if(!s||v.id!==e.id||!Number.isInteger(index)||index< -1)return
  const layout=seatsFor(v.id)
  const seat=index===-1?layout?.driver:layout?.passengers[index]
  if(!seat)return
  const {yaw,pitch,roll}=v
  // Drop any late foot/parcel/gesture state before the avatar solves IK.
  frame.ride=frame.held=frame.carry=null
  frame.passengerHands=undefined
  frame.sitting=frame.basketSeat=frame.cart=frame.transfer=undefined
  frame.hailAge=frame.strike=frame.badminton=frame.water=frame.ground=undefined
  frame.speed=v.speed;frame.yaw=yaw;frame.contact=1;frame.grounded=true;frame.side=1
  frame.still=frame.charge=frame.release=frame.strafe=frame.steer=0
  frame.vertical=v.speed*Math.sin(pitch)
  if(s.cart)return cartPose(s,v,frame)
  const support=s.cabin?0:clamp((.63-Math.abs(v.speed))/.45)
  const still=support*support*(3-2*support)
  if(index===-1){
    frame.action='ride';frame.steer=v.steer
    frame.still=still
    frame.ride=controls(s,v,1-support)
    return {p:pilot(v.p,s,v),yaw,pitch,roll}
  }
  if(!s.cabin){
    frame.passengerHands='waist'
    frame.action='ride';frame.ride=pillion(s,seat,still,v,driverLook)
    return {p:seatPoint(v,seat),yaw,pitch,roll}
  }
  // Room indices omit reserved shuttle seats. Resolve by cushion in
  // chassis space, then use the slot's own deck and knee clearance.
  const at=delta(seat,s.offset)
  const slot=e.seat?.slots.find(t=>dist(t.at,at)<.001)
  const height=slot?.height??seat[1]-s.foot[1]
  const dock:Vec=[seat[0],seat[1]-height,seat[2]]
  frame.action='sit';frame.speed=frame.vertical=0
  frame.passengerHands='lap'
  frame.sitting={height,depth:slot?.depth??.46,yaw:frame.looking??0}
  return {p:mountPoint(v,dock),yaw,pitch,roll}
}
