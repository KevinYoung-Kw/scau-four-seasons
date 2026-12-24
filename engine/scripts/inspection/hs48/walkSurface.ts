// SPDX-License-Identifier: MIT
// The arcade floor and its treads are separate contact pages. Projecting
// them onto bare earth would move the route into the shops' foundations.
import type {SurfaceData} from '../../../src/content/surface'
import type {Vec} from '../../../src/content/schema'

export const parcelWalk=(key:string)=>key==='hs.walk.parcel.arcade'||key==='hs.walk.parcel.stairs'

export function walkSurface(s:SurfaceData,x:number,z:number):Vec{
  const bed=s.height(x,z)
  const tops=s.levels(x,z).filter(p=>p.y>bed&&p.y<bed+2.12&&
    (p.id.startsWith('surface.hsreal-east-steps.')||p.id.startsWith('surface.hsreal-lower-paving.')))
  return [x,Math.max(bed,...tops.map(q=>q.y)),z]
}
