// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
import type {World} from '../kernel/world'
import {clamp,dist,wave} from '../kernel/math'
import {vehicleFoot} from '../systems/riding'
import {seatsFor} from './vehicleSeats'
import type {RoomVehicle,VehiclePose} from './types'

const ms=(v:number)=>Math.round(v*1000)/1000
/** Camera yaw follows the viewer. Wheel, chassis and both riders always
 * follow the vehicle's heading, including reverse and banking. */
export function drivenPose(w:World):VehiclePose|undefined{
  const id=w.actor.riding
  if(!id||!seatsFor(id))return
  const spec=w.defs.get(id)?.ride,v=w.state.vehicles[id]
  if(!v||!spec)return
  const {yaw,pitch,roll,speed,steer,wheelTravel,crank}=v
  const at=vehicleFoot(w.physics.p(id),spec,yaw,pitch,roll)
  return {id,p:at.map(ms) as Vec,yaw:ms(wave(yaw)),pitch:ms(wave(pitch)),roll:ms(wave(roll)),
    speed:ms(speed),steer:ms(steer),travel:ms(wheelTravel%10000),
    ...(crank===undefined?{}:{crank:ms(wave(crank))}),...(v.cartSeat?{cart:true}:{})}
}

const mix=(a:number,b:number,t:number)=>a+(b-a)*t
const turn=(a:number,b:number,t:number)=>a+wave(b-a)*t
export function blendRide(a:RoomVehicle,b:RoomVehicle,t:number):RoomVehicle{
  if(t>=1||a.id!==b.id||a.driver!==b.driver||dist(a.p,b.p)>18)return b
  if(t<=0)return a
  const delta=b.travel-a.travel
  return {...b,p:[mix(a.p[0],b.p[0],t),mix(a.p[1],b.p[1],t),mix(a.p[2],b.p[2],t)],
    yaw:turn(a.yaw,b.yaw,t),pitch:turn(a.pitch,b.pitch,t),roll:turn(a.roll,b.roll,t),
    steer:mix(a.steer,b.steer,t),speed:mix(a.speed,b.speed,t),
    travel:a.travel+(Math.abs(delta)>5000?delta-Math.sign(delta)*10000:delta)*t,
    ...(a.crank!==undefined&&b.crank!==undefined?{crank:turn(a.crank,b.crank,t)}:{})}
}

/** The car and all occupants sample one short history. Duplicate vehicles
 * in consecutive server snapshots must not insert a stop between every two
 * driver inputs. A real stop is sent explicitly with speed zero. */
export class VehicleTrack{
  private points:{v:RoomVehicle;t:number}[]=[]
  push(v:RoomVehicle,t:number){
    const points=this.points,prev=points.at(-1),a=prev?.v
    if(prev&&a){
      if(t<=prev.t||v.driver!==a.driver||t-prev.t>420||dist(a.p,v.p)>18)points.length=0
      else if(a.p.every((n,i)=>n===v.p[i])&&a.yaw===v.yaw&&a.pitch===v.pitch&&a.roll===v.roll&&
        a.steer===v.steer&&a.speed===v.speed&&a.travel===v.travel&&a.crank===v.crank){
        prev.v=v
        if(!v.speed&&(points.length===1||t-prev.t>190)){
          points.splice(0,points.length-1)
          prev.t=t
        }
        return
      }
    }
    points.push({v,t})
    if(points.length>10)points.shift()
  }
  sample(t:number):RoomVehicle|undefined{
    const points=this.points
    while(points.length>2&&points[1].t<=t)points.shift()
    const [a,b]=points
    if(!a||!b)return a?.v
    return blendRide(a.v,b.v,clamp((t-a.t)/(b.t-a.t)))
  }
}
