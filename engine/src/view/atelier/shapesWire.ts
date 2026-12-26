// SPDX-License-Identifier: MIT
import {BufferAttribute,BufferGeometry,type TypedArray} from 'three'

/** Plain geometry only. A stitched match face also carries the neck
 * weights and eyelid normals. Materials and skeletons stay in the scene. */
export type HeadParts={face:BufferGeometry;hair:BufferGeometry}
type Lane={array:TypedArray;size:number;normalized:boolean}
type Shape={index:Lane;fields:Record<string,Lane>;relative:boolean;poses:Lane[];normals?:Lane[]}
export type HeadWire={face:Shape;hair:Shape}

export function packHead({face,hair}:HeadParts){
  const buffers=new Set<ArrayBuffer>()
  function lane(a:BufferAttribute):Lane{
    buffers.add(a.array.buffer as ArrayBuffer)
    return {array:a.array,size:a.itemSize,normalized:a.normalized}
  }
  function shape(g:BufferGeometry):Shape{
    const fields:Record<string,Lane>={}
    for(const [key,a] of Object.entries(g.attributes))fields[key]=lane(a as BufferAttribute)
    return {index:lane(g.index!),fields,relative:g.morphTargetsRelative,
      poses:(g.morphAttributes.position??[]).map(a=>lane(a as BufferAttribute)),
      normals:g.morphAttributes.normal?.map(a=>lane(a as BufferAttribute))}
  }
  const data={face:shape(face),hair:shape(hair)}
  return {data,transfer:[...buffers]}
}

export function unpackHead({face,hair}:HeadWire):HeadParts{
  const field=({array,size,normalized}:Lane)=>new BufferAttribute(array,size,normalized)
  function shape(s:Shape){
    const g=new BufferGeometry().setIndex(field(s.index))
    for(const [key,a] of Object.entries(s.fields))g.setAttribute(key,field(a))
    if(s.poses.length)g.morphAttributes.position=s.poses.map(field)
    if(s.normals?.length)g.morphAttributes.normal=s.normals.map(field)
    g.morphTargetsRelative=s.relative
    return g
  }
  return {face:shape(face),hair:shape(hair)}
}
