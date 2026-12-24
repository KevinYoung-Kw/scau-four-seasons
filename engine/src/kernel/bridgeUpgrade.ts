// SPDX-License-Identifier: MIT
import type {World} from './world'
import type {Save} from './protocol'
import type {Vec} from '../content/schema'
import {serviceLanes} from '../systems/shuttleCall'
import {parkingPose} from '../systems/chassis'
import {vehicleBody,vehicleClearance,vehicleFoot,vehicleQ} from '../systems/riding'
import {passengerFrame} from '../systems/transfer'
import {pilot} from '../systems/cabin'
import {clamp,delta,dist,look,vadd,wave} from './math'

/** Only for snapshots signed before the pergola. These are the old
 * first/last segment numbers, and the number of extra segments inserted
 * between the unchanged endpoints. Never choose a nearby parallel leg. */
const spans=new Map([[1,[5,7,3]],[4,[23,25,4]]])
function shiftService(w:World,data:Save){
  const id='fleet.zijing',v=data.state.vehicles[id],service=v?.service
  if(!service)return
  const span=spans.get(service.stop)
  if(!span||service.segment<span[0])return
  const [first,last,added]=span
  const line=serviceLanes.get(id)![service.stop]
  if(service.segment+added+1>=line.length)throw Error('invalid-service')
  if(service.segment>last){
    service.segment+=added
    return
  }
  const actor=data.state.actor,body=data.objects[id],e=w.defs.get(id)!,ride=e.ride!
  const old=vehicleFoot(body.p,ride,v.yaw,v.pitch,v.roll),x=old[0]
  const sign=Math.sign(line[last+added+1][0]-line[first][0])
  let k=first
  while(k<last+added&&(x-line[k+1][0])*sign>0)k++
  service.segment=k
  // The old overpass lane coincides with new posts. Retain longitudinal
  // progress and preserve the occupied seat, speed, bus call and odometer.
  if(x<235||x>566)return
  const p=w.physics,s=p.stream!.data,from=line[k],to=line[k+1]
  const z=from[2]+(to[2]-from[2])*clamp((x-from[0])/(to[0]-from[0]))
  const y=s.roads!.upper(x,z)??s.roadHeight(x,z)
  const at:Vec=[x,y,z],yaw=look(from,to)
  if(Math.abs(z-old[2])>2.8||Math.abs(y-old[1])>.36||Math.abs(wave(yaw-v.yaw))>.16||
    actor.transition?.host===id||service.door)throw Error('changed-service-lane')
  p.ensure(at)
  const fit=parkingPose(p,e,at,yaw)
  if(!fit||fit.axles?.air||Math.abs(fit.p[1]-y)>.18||
    vehicleClearance(p,e,fit.p,yaw,fit.pitch,v.steer,actor.seated?.host===id,fit.roll))throw Error('changed-service-clearance')
  v.yaw=yaw;v.pitch=fit.pitch;v.roll=fit.roll
  if(fit.springs)v.springs=fit.springs
  body.p=vehicleBody(fit.p,ride,yaw,fit.pitch,fit.roll)
  body.q=vehicleQ(yaw,fit.pitch,fit.roll)
  if(actor.seated?.host===id){
    const slot=w.seats.byKey.get(actor.seated.slot)!.slot
    const seat=passengerFrame(slot,body)
    if(dist(data.state.lastSafe.p,actor.p)<.03)data.state.lastSafe.p=[...seat.p]
    actor.p=seat.p
    actor.seated.yaw=seat.yaw
  }
}

const obstacle=(id:string|null|undefined)=>!!id&&/^surface\.zijing-(bed|socket|box|outer|frame)\./.test(id)

/** Reuse only the cross-section at the saved X, and only for a pose
 * intersecting a new solid. The road beneath the span is a separate level. */
export function refitBridge(w:World,data:Save){
  const p=w.physics,a=data.state.actor,s=p.stream?.data,g=s?.roads
  const deck=s?.layers?.viaduct
  if(!deck||!g)return
  if(data.state.vehicles['fleet.zijing']?.service){
    shiftService(w,data)
    w.load(data)
  }
  const move=(at:Vec)=>{
    const d=delta(at,a.p)
    for(const key of [a.held,a.device?.offhand?.id])if(key)data.objects[key].p=vadd(data.objects[key].p,d)
    if(dist(data.state.lastSafe.p,a.p)<.04)data.state.lastSafe.p=[...at]
    a.p=at
  }
  const column=([x,y,z]:Vec)=>{
    const top=g.upper(x,z)
    if(top===undefined||Math.abs(top-y)>.24)return
    const i=Math.round(x)-deck.rows[0][0][0],row=deck.rows[i]
    if(!row)return
    const centre=(row[0][2]+row.at(-1)![2])/2
    const sign=Math.sign(z-centre)
    const lanes=deck.lanes[i].filter(l=>l[0]*sign>0)
    const outside=Math.max(...lanes.map(l=>Math.abs(l[0])))
    const targets=lanes.map(([d,width])=>{
      const next=centre+d,at:Vec=[x,g.upper(x,next)!,next]
      return {at,side:Math.abs(z-next),narrow:width<1,walk:Math.abs(d)===outside}
    })
    return targets.filter(t=>t.side<=2.7&&Math.abs(y-t.at[1])<.24).sort((u,v)=>u.side-v.side)
  }
  for(const e of w.rides){
    const id=e.id,v=data.state.vehicles[id],r=e.ride!,body=data.objects[id],tow=data.state.collection
    if(v.service||v.fall||v.axles?.air||v.axles?.falling||v.coast?.slide||r.cart||
       a.transition?.host===id||a.righting?.id===id||a.seated?.host===id||tow?.owner===id&&(tow.train.length||tow.pending.length))continue
    const original=vehicleFoot(body.p,r,v.yaw,v.pitch,v.roll)
    const targets=column(original)
    if(!targets?.length)continue
    p.ensure(original)
    const driven=a.riding===id
    if(!obstacle(vehicleClearance(p,e,original,v.yaw,v.pitch,v.steer,driven,v.roll)))continue
    for(const {at,narrow,walk} of targets){
      if(walk||narrow&&r.cabin)continue
      const fit=parkingPose(p,e,at,v.yaw)
      if(!fit||fit.axles?.air||Math.abs(fit.p[1]-at[1])>.16||
         vehicleClearance(p,e,fit.p,v.yaw,fit.pitch,v.steer,driven,fit.roll))continue
      v.pitch=fit.pitch;v.roll=fit.roll
      if(fit.springs)v.springs=fit.springs
      body.p=vehicleBody(fit.p,r,v.yaw,v.pitch,v.roll)
      body.q=vehicleQ(v.yaw,v.pitch,v.roll)
      if(driven)move(pilot(fit.p,r,v))
      w.load(data)
      break
    }
  }
  if(!a.grounded||a.riding||a.seated||a.transition||a.tether||a.flight||a.water||
     a.loading||a.righting||a.reach||a.dribble&&a.dribble.mode!=='hold')return
  const targets=column(a.p)
  if(!targets?.length)return
  p.ensure(a.p)
  const held=[a.held,a.device?.offhand?.id].filter((id):id is string=>!!id)
  const ignore=['player',...held],old=p.support(a.p,.32,.52,ignore)
  if(!obstacle(p.standBlocker(a.p,ignore,.06))&&!obstacle(old?.id))return
  for(const {at} of targets){
    const hit=p.support(at,.05,.08,ignore)
    if(!hit?.id.startsWith('surface.zijing-'))continue
    at[1]=hit.y+.015
    if(p.standBlocker(at,ignore)||held.some(k=>{
      const o=data.objects[k]
      return p.blocked(vadd(o.p,delta(at,a.p)),p.object(k).collider(0).shape,ignore,o.q)
    }))continue
    move(at)
    w.load(data)
    break
  }
}
