// SPDX-License-Identifier: MIT
import type {World} from './world'
import type {Save} from './protocol'
import {RADIUS} from './protocol'
import type {SurfaceData} from '../content/surface'
import type {Vec} from '../content/schema'
import {delta,plane,vadd} from './math'
import {isLoose} from '../systems/dribble'

// No page-wide fallback. The signed revision must account for the actual
// obstruction at this foot, including the new owner of a cross-tile tree.
function alteredFixture(s:SurfaceData,at:Vec){
  const spec=s.layers?.relief?.spec
  const out:string[]=[]
  for(const lamp of spec?.posts??[]){
    const [x,y,z]=lamp.base
    if(Math.hypot(x*.01-at[0],z*.01-at[2])<RADIUS+.21&&at[1]>y*.01-.75&&at[1]<y*.01+1)
      out.push(lamp.page)
  }
  for(const {tree} of spec?.transplants??[]){
    const i=tree*6,t=s.trees,h=s.shape.tile
    const r=Math.min(.32,Math.max(.067,t[i+3]*.045))
    if(Math.hypot(t[i]-at[0],t[i+2]-at[2])<RADIUS+r+.025&&Math.abs(at[1]-t[i+1])<.75)
      out.push('surface.trunk.'+Math.floor(t[i]/h)+'.'+Math.floor(t[i+2]/h))
  }
  return out
}

/** Resolve only a previously valid standing save inside a relocated narrow
 * fixture. Minimise horizontal shift on that very floor. Never step across
 * a wall, a floor change or water; never move a rider or an active bounce. */
export function clearChangedFoot(w:World,data:Save,held:string[],marker?:Vec,layerName?:string):Vec|undefined{
  const p=w.physics,a=data.state.actor,s=p.stream?.data
  // A saved return point represents a separate standing location. Never
  // translate the current hand, vehicle or bounce to repair that point.
  if(!s||!marker&&(!a.grounded||a.riding||a.seated||a.transition||a.tether||a.flight||
    a.water||a.stance||a.loading||a.righting||a.reach||isLoose(a.dribble)))return
  const from=marker??a.p,ignore=['player',...held]
  const ids=alteredFixture(s,from)
  if(ids.length!==1)return
  if(layerName&&!s.pages.get(s.cell(from[0],from[2]))?.some(r=>
    r.key===ids[0]&&!r.support&&r.layer===layerName))return
  w.load(data)
  p.ensure(from)
  const obstruction=ids[0],blocked=p.standBlocker(from,ignore)
  const except=[...ignore,obstruction]
  const start=p.support(from,.09,.13,except)
  if(!start?.id.startsWith('surface.')||p.waterAt(from))return
  // A newly sloped floor and a relocated lamp can both touch the capsule.
  // Rapier may report either one first. Exclude only the same sole band
  // as the walk below and still require this exact fixture and no other.
  if(blocked!==obstruction&&(blocked!==start.id||!blocked.startsWith('surface.ground.')||
      p.standBlocker(from,ignore,.06)!==obstruction))return
  if(p.standBlocker(from,except,.06))return
  const layer=start.id.split('.').slice(0,2).join('.')+'.'
  // A 4 cm radial increment includes the largest supported tree plus a
  // capsule. Try a deterministic bearing order so a replay has one outcome.
  for(let i=1;i<=20;i++)for(let j=0;j<16;j++){
    const angle=j*Math.PI/8,d=.04*i
    const q:Vec=[from[0]+d*Math.cos(angle),from[1],from[2]+d*Math.sin(angle)]
    const foot=p.support(q,.24,.24,ignore)
    if(!foot?.id.startsWith(layer)||Math.abs(foot.y-start.y)>.21)continue
    q[1]=foot.y+.015
    if(p.waterAt(q)||p.standBlocker(q,ignore,0,.008)||p.traceWalk(from,q,except))continue
    const offset=delta(q,from)
    let clear=true
    const n=Math.ceil(plane(from,q)/.08)
    for(let k=1;k<=n;k++){
      const f=k/n,point=vadd(from,offset,f)
      const hit=p.support(point,.055,.09,except)
      if(!hit?.id.startsWith(layer)||p.waterAt(point)||p.standBlocker(point,except,.06)||
        held.some(id=>{
          const o=data.objects[id]
          return p.blocked(vadd(o.p,offset,f),p.object(id).collider(0).shape,k===n?ignore:except,o.q)
        })){
        clear=false
        break
      }
    }
    if(clear)return q
  }
}
