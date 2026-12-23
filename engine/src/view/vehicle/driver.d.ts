// SPDX-License-Identifier: MIT
import type * as T from 'three'
import type {Entity} from '../../content/schema'
import type {actorSample} from '../../systems/actor'
import type {pedalPose} from '../../systems/riding'
export function driverProfile(e:Entity):string|undefined
export function driver(skin:T.SkinnedMesh,rim:T.Object3D|undefined,car:T.Object3D,
  spec:NonNullable<Entity['ride']>,id:string,stance:Map<T.Bone,T.Matrix4>):{
  pose(sample:ReturnType<typeof actorSample>&{pedals?:ReturnType<typeof pedalPose>[];inBasket:boolean},
    transition?:{kind:string;progress:number;remaining:number;reversing:boolean},
    entry?:{time:number|null}):number
  release(progress:number):number
  restore():void
}|undefined
