// SPDX-License-Identifier: MIT
import {approaching,journey,manifest,services} from '../systems/shuttleService'
import {waitingPose,walkingAt,reliefManifest,reliefSlot} from './shuttleFoot'
import type {Entity,Vec,WorldDef} from '../content/schema'
import {matchesPlace,placeMatcher} from '../content/places'
import type {World} from '../kernel/world'
import {dist} from '../kernel/math'

export const fleetKinds=['bike','car','bus','cart'] as const
export const fleetLimits={text:96,items:500} as const
export type VehicleFilter={text?:string;kind?:typeof fleetKinds[number];recent?:boolean;limit?:number;offset?:number}
function checked(q:VehicleFilter){
  if(!q||typeof q!=='object'||Array.isArray(q)||Object.keys(q).some(k=>!['text','kind','recent','limit','offset'].includes(k))||
     q.text!==undefined&&(typeof q.text!=='string'||q.text.length>fleetLimits.text)||
     q.kind!==undefined&&!fleetKinds.includes(q.kind)||
     q.recent!==undefined&&typeof q.recent!=='boolean'||
     q.offset!==undefined&&(!Number.isSafeInteger(q.offset)||q.offset<0)||
     q.limit!==undefined&&(!Number.isInteger(q.limit)||q.limit<1||q.limit>fleetLimits.items))throw Error('invalid-fleet-query')
  return q
}
export const vehicleKind=(v:Entity)=>v.ride?.cart?'cart' as const:!v.ride?.cabin?'bike' as const:v.tags?.includes('coach')?'bus' as const:'car' as const
type Source=Pick<World,'state'|'actor'|'rides'|'locality'|'def'|'position'>&Partial<Pick<World,'basketContents'|'movement'>>
function collect(w:Source){
  const a=w.actor
  return w.rides.map(e=>{
    const id=e.id,v=w.state.vehicles[id],p=w.position(id),address=w.locality.at(p)
    const service=v.service
    const relief=v.curb?.relief,crew=service?manifest(id,service,w.state.tick):relief&&reliefManifest(id,relief,w.state.tick)
    const local=w.movement?.vehicle()===id?w.movement.riding():undefined
    const state=local?local.phase:service?'in-service':a.riding===id?'riding':a.transition?.host===id?'transfer':a.righting?.id===id?'righting':v.fall?v.fall.phase==='loose'?'tipping':'fallen':v.coast?'coasting':'parked'
    return {entity:e,row:{id,name:e.name,kind:vehicleKind(e),asset:e.view?.asset,
      ...e.view?.badge&&{model:{...e.view.badge}},position:[...p] as Vec,
      ...e.ride?.basket&&{basket:w.basketContents?.(id)??[]},
      ...v.curb?.walking.length&&{alighting:v.curb.walking.map(k=>({id:id+'.rider.'+k.rider,...walkingAt(k,w.state.tick)}))},
      ...relief&&{relief:crew},
      ...service&&{service:{...journey(id,service),phase:service.phase,...crew,
        stations:services.get(id)!.stops.map(({name,platform},index)=>({
          index,name,platform,arrival:approaching(id,service,p,index,w.state.tick),
          waiting:waitingPose(id,index,v,w.state.tick),navigate:{type:'pin',p:platform},
          command:a.seated?.host===id?{type:'stand',at:index}:{type:'summon',id,pickup:index}
        })),
        ...a.seated?.host===id?{leave:{type:'stand'},...service.drop!==undefined&&{cancelStop:{type:'stand',at:'cancel'}}}:
          {pickupRequest:{type:'summon',id},hailRequest:{type:'summon',id,pickup:'hail'},
          ...(service.pickup!==undefined||service.hail)&&{cancelPickup:{type:'summon',id,pickup:'cancel'}}}}},
      ...e.ride?.cabin&&e.seat&&{passengers:e.seat.slots.map((slot,i)=>({
        number:i+1,sit:{type:'sit',id:id+'.'+slot.id},rearFacing:Math.cos(slot.yaw??0)<0,
        occupied:a.seated?.slot===id+'.'+slot.id||!!relief&&slot.id===reliefSlot||!!crew?.riders.some(r=>r.seat===slot.id&&r.progress===1)
      }))},
      ...e.ride?.cart&&{cart:{push:{type:'ride',id},sit:{type:'sit',id},seated:!!v.cartSeat,
        ...v.cartSeat&&{stroke:{...v.cartSeat}}}},
      address,distance:dist(p,a.p),state,summon:!!e.ride?.summon,lastUsed:v.lastUsed,
      odometer:v.odometer,speed:local?.speed??v.speed,...v.fall&&{tilt:v.roll,balance:{...v.fall}},...v.coast?.slide&&{slide:{...v.coast.slide}},marked:a.destination===id}}
  })
}
type Item=ReturnType<typeof collect>[number]
const ordered=(a:Item,b:Item)=>a.row.distance-b.row.distance||
  (a.row.id===b.row.id?0:a.row.id<b.row.id?-1:1)
function matching(def:WorldDef,text:string){
  const matchers=text.normalize('NFKC').trim().split(/\s+/).filter(Boolean).map(placeMatcher)
  return ({entity,row:{address}}:Item)=>matchers.every(match=>
    matchesPlace(def,entity,match)||match(address.name)||match(address.region)||match(address.area))
}

/** One tick, detached values, no planning or boarding probes. Addresses
 * follow the active vehicle poses, not the Blender placement. Use the
 * actual route and interaction APIs to check doors or an intended action. */
export function vehicleDirectory(w:Source){
  const data=collect(w).sort(ordered),tick=w.state.tick,def=w.def
  return (request:VehicleFilter={})=>{
    const {text='',kind,recent=false,offset=0,limit=40}=checked(request)
    const matches=matching(def,text)
    const candidates=data.filter(item=>(!kind||item.row.kind===kind)&&
      (!recent||item.row.lastUsed!==undefined)&&matches(item))
    if(recent)candidates.sort((a,b)=>b.row.lastUsed!-a.row.lastUsed!||ordered(a,b))
    const items=candidates.slice(offset,offset+limit).map(item=>structuredClone(item.row))
    const next=offset+items.length
    return {map:def.id,version:def.version,tick,total:data.length,matched:candidates.length,
      offset,items,...next<candidates.length&&{next}}
  }
}
