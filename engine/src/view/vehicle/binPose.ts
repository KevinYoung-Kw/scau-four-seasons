// SPDX-License-Identifier: MIT
import type {Vec} from '../../content/schema'
import {clamp,wave} from '../../kernel/math'
import {binFloor} from '../../systems/binRide'
import type {AvatarFrame} from '../avatar'

// Shared by the local student and every peer. The hip, shoes and camera
// all ride the bin, not the yaw angle of the vehicle pulling it.
export function binPose(frame:AvatarFrame,centre:Vec,b:{yaw:number;pitch:number;roll:number},look:number,id=''){
  const {yaw,pitch,roll}=b
  frame.action='sit'
  frame.ride=frame.held=frame.carry=null
  frame.inBin={id,center:centre,yaw,pitch,roll}
  frame.sitting={height:.462,depth:.44,yaw:clamp(wave(look-yaw),-.42,.42)}
  frame.passengerHands=undefined
  frame.basketSeat=frame.transfer=frame.cart=frame.ground=frame.water=frame.strike=frame.badminton=undefined
  frame.looking=frame.sitting.yaw
  frame.speed=frame.vertical=frame.still=frame.steer=frame.strafe=frame.charge=frame.release=0
  frame.yaw=yaw;frame.contact=1;frame.grounded=true
  return {p:binFloor(centre,b),yaw,pitch,roll}
}
