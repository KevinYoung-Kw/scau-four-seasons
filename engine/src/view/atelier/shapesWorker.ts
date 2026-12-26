// SPDX-License-Identifier: MIT
import type {Portrait} from '../../content/portrait'
import type {Cage} from './cage'
import {coiffure} from './hair'
import {faceSurface} from './surface'
import {packHead} from './shapesWire'

// This worker knows no names, network ids, textures, DOM or GPU objects.
// A single immutable cage serves the entire local cast.
let cage:Cage
self.onmessage=({data}:MessageEvent<{cage:Cage}|{portrait:Portrait;fine:boolean}>)=>{
  if('cage' in data){cage=data.cage;return}
  const face=faceSurface(cage,data.portrait),hair=coiffure(data.portrait,data.fine,cage)
  const packet=packHead({face,hair})
  self.postMessage(packet.data,{transfer:packet.transfer})
}
