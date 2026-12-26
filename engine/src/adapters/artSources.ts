// SPDX-License-Identifier: MIT
// Authoring only. Bind a transfer plate to what the renderer actually
// sees, including WSP cuts, garden cells and out-of-band tree placements.
import * as T from 'three'
import type {WorldDef} from '../content/schema'
import {hash} from '../content/compiler'
import {digest} from '../authoring/storage'
import {surfaceFor} from '../content/surface'
import {planGrove} from '../view/grounds/grovePlan'
import {spanFaces,spanReserve} from '../view/grounds/terrainSpan'
import {assembleApron} from '../view/aprons'
import {plantingFor} from './sitePlantings'
import {roadParcels} from '../view/roads'
import gate from '../view/gateApron.json'
import pavement from '../view/botany/paving.json'
import {roadCoats} from '../content/landscape'
import {activeModels} from '../content/modelRefs'

export function staticModels(d:WorldDef){
  const fixed=new Set(d.entities.filter(e=>e.view?.kind==='model'&&!e.ride&&
    (!e.body||e.body.mode==='fixed')).map(e=>e.view!.asset))
  return activeModels(d).filter(([key])=>fixed.has(key))
}

function frontages(d:WorldDef){
  const out:Buffer[]=[],m=new T.Matrix4(),p=new T.Vector3()
  const base=new T.ShaderMaterial()
  for(const record of surfaceFor(d)!.layers?.fit?.frontages??[]){
    const group=assembleApron(record,base,false)
    group.updateMatrixWorld(true)
    for(const obj of group.children){
      if(!(obj instanceof T.Mesh))continue
      const g=obj.geometry
      const pos=g.getAttribute('position'),ink=g.getAttribute('ink')
      if(g.index||pos.count%3||ink.count!==pos.count)throw Error('Unexpected frontage geometry')
      const count=obj instanceof T.InstancedMesh?obj.count:1
      const buf=Buffer.alloc(40*(pos.count/3)*count)
      let offset=0
      for(let instance=0;instance<count;instance++){
        if(obj instanceof T.InstancedMesh){obj.getMatrixAt(instance,m);m.premultiply(obj.matrixWorld)}
        else m.copy(obj.matrixWorld)
        for(let k=0;k<pos.count;k++){
          p.fromBufferAttribute(pos,k).applyMatrix4(m)
          buf.writeFloatLE(p.x,offset);buf.writeFloatLE(p.y,offset+4);buf.writeFloatLE(p.z,offset+8)
          offset+=12
          if(k%3===2){
            for(let i=0;i<4;i++)buf[offset++]=ink.array[4*k+i]
          }
        }
      }
      out.push(buf)
      g.dispose()
      if(obj instanceof T.InstancedMesh)obj.dispose()
    }
  }
  base.dispose()
  const s=surfaceFor(d)!,span=s.layers?.relief?.spec.span
  if(span){
    const packet=Buffer.alloc(spanReserve(span.page,span)*40)
    let offset=0
    spanFaces(s,span,(a,b,c,colour)=>{
      for(const p of [a,b,c])for(const coord of p)offset=packet.writeFloatLE(coord,offset)
      packet.set(colour,offset)
      offset+=4
    })
    if(offset!==packet.length)throw Error('Invalid span projection')
    out.push(packet)
  }
  return Buffer.concat(out)
}
export function flightInputs(d:WorldDef){
  const s=surfaceFor(d)!,atlas=d.atlas!
  const boxes=d.entities.flatMap(e=>e.id.startsWith('grounds.')&&e.body?.shape==='box'?
    [{id:e.id.slice('grounds.'.length),center:e.p,size:e.body.size}]:[])
  const extra=planGrove(boxes).roots.flat()
  for(const t of plantingFor(atlas)?.trees??[])extra.push(...t.p,t.radius,t.h,t.code)
  const trees=Buffer.from(Float32Array.from(extra).buffer),cells=frontages(d)
  const fixed=new Set(staticModels(d).map(([k])=>k))
  const signature={
    gate:digest(gate),paving:digest(pavement),roads:digest({roadParcels,roadCoats}),
    fronts:hash(cells),plantings:hash(trees),
    stations:digest(d.entities.filter(e=>e.anchor).map(e=>[e.id,e.p[0],e.p[2]]).sort()),
    placements:digest(d.entities.filter(e=>e.view?.asset&&fixed.has(e.view.asset)).map(e=>[e.id,e.p,e.yaw,e.body?.rotation]).sort())
  }
  return {trees,cells,signature,count:s.trees.length/6+extra.length/6}
}
