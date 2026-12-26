// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'

export type Side=0|1
export type Topic='walk'|'badminton'|'football'|'parcel'
export type Lobby={capacity?:number;title:string;topic:Topic;open:boolean;owner:string;locked:boolean}
export type Listing={capacity?:number;id:string;title:string;topic:Topic;seats:number;online:number;activity:'idle'|'offer'|'badminton'|'football';locked:boolean}
export type LobbyAction={op:'lobby';kind:'publish'|'hide'|'lock'|'unlock';topic?:Topic}
export type Sport='badminton'|'football'
export type Action='kick'|'smash'|'drop'|'clear'|'wave'
export type Mode='foot'|'ride'|'sit'|'swim'|Sport
/** Chassis transform about the floor datum, in metres and radians. Seat
 * ownership belongs to the room. Only the driver supplies motion. */
export type VehiclePose={id:string;p:Vec;yaw:number;pitch:number;roll:number;speed:number;steer:number;travel:number;crank?:number;cart?:boolean}
export type RoomVehicle=VehiclePose & {driver:string;passengers:string[]}
// Millimetres and milliradians, like the chassis stream. Order is
// one-based along the rope, or zero when this bin is rolling on its own.
export type BinSample=[bin:number,x:number,y:number,z:number,yaw:number,pitch:number,roll:number,down:number,order:number]
export type RoomBin={pose:BinSample;driver?:string;rider?:string;parked?:VehiclePose}
export type RoomActor={id:string;name:string;p:Vec;yaw:number;speed:number;mode:Mode;team?:Side;bot?:boolean;action?:Action;actionId?:number;parcel?:'hold'|'offer';look?:string;hair?:string;attire?:string;height?:number;dye?:string}
export type Stroke='primary'|'short'|'power'|'call'|'through'
export type CourtInput={op:'play';x:number;z:number;fast:boolean;key?:Stroke;power?:number}
export type RoomInput=
  | {op:'pose';p:Vec;yaw:number;speed:number;mode:'foot'|'ride'|'sit'|'swim';look?:string;hair?:string;attire?:string;height?:number;dye?:string;vehicle?:VehiclePose;bins?:BinSample[]}
  | {op:'bin';bin:number}
  | {op:'board';id:string;driver:string}
  | {op:'alight'}
  | {op:'glance';turn:number}
  | {op:'wave'|'accept'|'decline'|'exit'|'again'|'cancel'|'ready'}
  | {op:'parcel';act:'take'|'offer'|'receive'|'deliver'|'return'}
  | {op:'ask';sport:Sport;format:'versus'|'together'|'practice'|'doubles'}
  | CourtInput
export type RoomEvent={id:number;at:number;kind:'line'|'kick'|'swing'|'whistle'|'goal'|'point'|'arrival'|'wave';text:string;by?:string;actor?:string}
export type Offer={host:string;sport:Sport;format:'versus'|'together'|'practice'|'doubles';ends:number;guest?:string;ready:string[];extra:string[];lockAt?:number}
export type LiveMatch={
 sport:Sport;phase:'ready'|'live'|'point'|'over';score:[number,number];players:string[];time:number
 ball:Vec;velocity:Vec;serve:Side;owner?:string;hits:number;hint:string;target?:Vec;doubles?:boolean;receiver?:string
}
export type Parcel={holder:string;first:string;offerUntil?:number;accepted?:string;since:number;delivered?:number}
export type RoomFrame={tick:number;lobby?:Lobby;actors:RoomActor[];events:RoomEvent[];offer?:Offer;game?:LiveMatch;host?:string;parcel?:Parcel;missing?:string[];vehicles?:RoomVehicle[];bins?:RoomBin[]}
export const RATE=60
export type Say=(kind:RoomEvent['kind'],text:string,by?:string,actor?:string)=>void
export interface MatchEngine { actors:RoomActor[];game:LiveMatch; step():void; play(id:string,input:CourtInput):void; substitute?(id:string):boolean }
