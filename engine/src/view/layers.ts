// SPDX-License-Identifier: MIT
// Optional presentation adapters are selected by the offline build. A data
// pack can never register JS, request an external URL or start a second world.
import type * as T from 'three'
import type {World} from '../kernel/world'
import type {Entity,Vec} from '../content/schema'
import type {Precipitation} from './precipitation'
import type {Sky} from './sky'
import type {Landscape} from './campus'
import type {RegionalSource} from './siteStream'

export type LayerHost={
  world:World;scene:T.Scene;renderer:T.WebGLRenderer;sky:Sky;weather:Precipitation;compact:boolean;software:boolean
  partition:(mesh:T.Object3D)=>void
  regional?:RegionalSource
  primeRegion?:(root:T.Group)=>Promise<unknown>
  prepareRegion?:(mesh:T.Object3D,asset:string)=>void
}
export type Layer={
  stream?:Pick<Landscape,'prime'|'preloadLanding'|'prepareArrival'|'prepareOpening'|'settle'|'metrics'|'setStockHidden'|'focus'|'lampAt'|'lintels'>
  showcase?:(entity:Entity,mesh:T.Object3D)=>void
  attach:(entity:Entity,mesh:T.Object3D)=>void
  chaseCeiling?:(pivot:Vec,goal:Vec)=>number|undefined
  draw:(camera:T.PerspectiveCamera,seconds:number)=>void
}
const registry=new Map<string,(host:LayerHost)=>Layer>()
export function registerLayer(map:string,factory:(host:LayerHost)=>Layer){
  if(registry.has(map))throw Error('duplicate-presentation '+map)
  registry.set(map,factory)
}
export function mountLayer(host:LayerHost){
  return registry.get(host.world.def.id)?.(host)
}
