// SPDX-License-Identifier: MIT
// A survey is a read-only query. Do not alter runtime physics or navigation.
import type {SurfaceData} from '../../../src/content/surface'

type Hit={id:string;y:number}
export function gradeHit(layers:Hit[],bed:number):Hit|undefined{
  // garden/ridge.py explicitly retains the original sports slab underneath
  // the replacement soil. Never select a higher roof, stair or upper gallery
  // just because it overlaps the centreline in plan.
  const grade=layers.find(q=>q.id.startsWith('surface.garden-ridge.'))
  const nearest=layers.reduce<Hit|undefined>((a,q)=>!a||Math.abs(q.y-bed)<Math.abs(a.y-bed)?q:a,undefined)
  return grade&&nearest?.id.startsWith('surface.ground.')&&grade.y>=nearest.y?grade:nearest
}
export function roadSupport(s:SurfaceData,x:number,z:number){
  const bed=s.roadHeight(x,z),layers=s.levels(x,z),upper=s.roads?.upper(x,z)
  if(upper!==undefined){
    const deck=layers.find(q=>q.id.includes('deck')||q.id.includes('bridge'))
    return {y:upper,bed,id:deck?.id??'navigation.deck',water:false}
  }
  const span=s.layers?.relief?.spec.span
  const hit=span&&layers.find(q=>q.id===span.key)||gradeHit(layers,bed)
  return {y:hit?.y??bed,bed,id:hit?.id,water:s.isWet(x,z)}
}
