// SPDX-License-Identifier: MIT
import type {Vec,WorldDef} from './schema'
import type {SurfaceData} from './surface'

// The same short run-up may be referenced by an entire parking area.
// One authored point, one compiled height. The last point is a tie to
// the unchanged upper landing. No route search runs while loading a save.
export type StreetAccess={arrival:string;paths:string[];before:Vec[];after:Vec[]
  adjacent?:{id:string;p:Vec;top:'ground'|'relief-kerb'}[]}
export type SourceAccess=Pick<WorldDef,'entities'|'paths'>

const identical=(p:Vec,q:Vec)=>p.every((n,k)=>n===q[k])

/** Validate against the actual parent path, interpolated grade and
 * installed model before assigning either the anchor or any route. */
export function applyStreetAccess(world:WorldDef,s?:SurfaceData):SourceAccess|undefined{
  const layer=s?.layers?.relief,plan=layer?.spec.street?.access
  if(!s||!layer||plan===undefined)return
  if(!plan||typeof plan.arrival!=='string'||!Array.isArray(plan.paths)||!plan.paths.length||
     plan.paths.length>256||!Array.isArray(plan.after)||!Array.isArray(plan.before)||
     plan.before.length!==plan.after.length+1||plan.after.length<2||plan.after.length>48||
     [...plan.before,...plan.after].some(p=>!Array.isArray(p)||p.length!==3||!p.every(Number.isFinite)))
    throw Error('Invalid entrance revision')
  const {before,after,arrival}=plan,remaining=new Set(plan.paths)
  const landing=world.entities.find(e=>e.id===arrival)
  if(!landing?.anchor?.travel||landing.body||landing.anchor.transfer||
     !identical(landing.p,before[0])||remaining.size!==plan.paths.length)
    throw Error('Stale travel point '+arrival)
  for(let i=0;i<before.length;i++){
    const [x,y,z]=before[i],[u,h,v]=after[i]??before[i]
    const sole=h-s.height(u,v)
    const from=s.height(x,z)-layer.at(x,z)
    if(i===after.length){
      const same=s.levels(x,z,1.76,true).at(-1),current=s.levels(x,z).at(-1)
      if(layer.at(x,z)||!same||!current||same.id!==current.id||same.y!==current.y||
         !(y-current.y>.008&&y-current.y<.045))throw Error('Stale upper landing '+arrival)
      continue
    }
    if(!s.inBounds(x,z)||!s.inBounds(u,v)||s.isWet(u,v)||
       Math.abs(y-from)>.035||Math.hypot(u-x,v-z)>(i?2:0)||Math.abs(y-h)>2||
       !(sole>=.009&&sole<=(i ? .075 : .02))||
       !s.levels(u,v).some(q=>q.id.startsWith('surface.ground.')&&Math.abs(h-q.y-sole)<.002))
      throw Error('Unsupported entrance point '+arrival+'/'+i)
  }
  const arrivals=new Map<string,Vec>([[arrival,after[0]]])
  const adjacent=plan.adjacent??[]
  if(!Array.isArray(adjacent)||adjacent.length>128)throw Error('Invalid adjacent arrivals')
  for(const site of adjacent){
    if(!site||typeof site.id!=='string'||arrivals.has(site.id)||!Array.isArray(site.p)||
       site.p.length!==3||!site.p.every(Number.isFinite)||!['ground','relief-kerb'].includes(site.top))
      throw Error('Invalid adjacent arrival')
    const old=world.entities.find(e=>e.id===site.id)
    const [x,y,z]=site.p,support=s.levels(x,z).at(-1)
    if(!old?.anchor?.travel||old.body||old.anchor.transfer||!identical(old.p,site.p)||
       !support?.id.startsWith('surface.'+site.top+'.')||s.isWet(x,z)||
       Math.abs(s.height(x,z)-layer.at(x,z)+.013-y)>.004||Math.abs(support.y-y)>.24)
      throw Error('Stale adjacent arrival '+site.id)
    arrivals.set(site.id,[x,Math.round((support.y+.014)*10000)/10000,z])
  }
  const source={entities:world.entities,paths:world.paths}
  const paths=world.paths.map(path=>{
    if(!remaining.has(path.id))return path
    if(!path.walkOnly||!path.destination||path.points.length<=after.length+1||
       before.slice(1).some((q,i)=>!identical(path.points[i],q)))
      throw Error('Stale street waypoints '+path.id)
    remaining.delete(path.id)
    const points=path.points.map((p,i):Vec=>i+1<after.length?[...after[i+1]]:p)
    return {...path,points}
  })
  if(remaining.size)throw Error('Incomplete street approach')
  world.entities=world.entities.map(e=>{
    const pos=arrivals.get(e.id)
    return pos?{...e,p:[...pos]}:e
  })
  world.paths=paths
  return source
}
