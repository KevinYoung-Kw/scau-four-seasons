// SPDX-License-Identifier: MIT
import type {Vec} from '../../src/content/schema'
import type {SurfaceData} from '../../src/content/surface'
import {delta,dist,vadd} from '../../src/kernel/math'

// Walk back over the whole signed connector and 12 m of the public route.
// Keep every supplied waypoint intact. Only the interpolated turning point
// can land on a buried road grid rather than the paving above it.
export function streetLeg(plan:readonly Vec[],access:readonly Vec[],surface:Pick<SurfaceData,'levels'>){
  const away=[plan.at(-1)!]
  let remaining=12+access.slice(1).reduce((sum,b,i)=>sum+dist(access[i],b),0)
  for(const q of plan.slice(0,-1).reverse()){
    const p=away.at(-1)!,d=dist(p,q)
    if(d>remaining){
      const cut=vadd(p,delta(q,p),remaining/d)
      const [x,y,z]=cut,levels=surface.levels(x,z)
      // levels() sorts the static supports by height and merges faces
      // within 5 mm. Stay within the same step as Navigation.walkProfile.
      const bed=levels.find(h=>Math.abs(h.y-y)<.005&&
        (h.id.startsWith('surface.ground.')||h.id.startsWith('surface.roadbed-edge.')))
      if(bed){
        const top=levels.filter(h=>h.y>bed.y&&h.y-y<.235).at(-1)
        if(top)cut[1]=top.y
      }
      away.push(cut)
      break
    }
    away.push(q)
    remaining-=d
    if(!remaining)break
  }
  return away
}
