// SPDX-License-Identifier: MIT
import * as T from 'three'
import {decodeBase64} from '../app/base64'
import {portableSHA256} from '../app/resources'
import {sourcePrimitive,sourceRaycast} from './modelSource'

type Recipe={asset:string;sha256:string;groups:number[][];corners:string;checksum:string}
type Screen={width:number;height:number}
const installed=new WeakSet<T.Group>()

// The source might never have been submitted to WebGL. In this case only
// the alternate geometry owns a renderer disposal listener for shared
// attributes. Dispose them together; Three drops each cached buffer once.
function retireWithSource(source:T.BufferGeometry,far:T.BufferGeometry){
  function retire(){
    source.removeEventListener('dispose',retire)
    far.dispose()
  }
  source.addEventListener('dispose',retire)
}

// One triple copies a run of source faces (65535, first, count) or selects
// three corners in the original index. Reject partial or oversized results.
function expand(words:Uint16Array,row:number[],index:Uint16Array){
  const [,,,vertices,faces,start,length,count]=row
  if(!count||count>=faces||index.length!==3*faces||index.length>=65535||!length||
    start%3||length%3||start+length>words.length||index.some(v=>v>=vertices))return
  const ids=new Uint16Array(count*3)
  let n=0
  for(let k=start;k<start+length;k+=3){
    const a=words[k],b=words[k+1],c=words[k+2]
    if(a===65535){
      if(!c||b+c>faces||n+c*3>ids.length)return
      ids.set(index.subarray(b*3,(b+c)*3),n)
      n+=c*3
    }else{
      if(Math.max(a,b,c)>=index.length||n+3>ids.length)return
      ids[n++]=index[a];ids[n++]=index[b];ids[n++]=index[c]
    }
  }
  if(n===ids.length)return ids
}

function prepare(root:T.Group,{asset,sha256,groups,corners,checksum}:Recipe){
  if(!groups.length||groups.length>128||corners.length>512*1024||
    portableSHA256(new TextEncoder().encode(JSON.stringify([asset,sha256,groups,corners])).buffer)!==checksum)return
  const words=new Uint16Array(decodeBase64(corners).buffer)
  const meshes=new Map<string,T.InstancedMesh>()
  root.traverse(mesh=>{
    if(!(mesh instanceof T.InstancedMesh))return
    const ref=sourcePrimitive(mesh)
    if(ref?.asset===asset){
      const key=ref.nodeIndex+':'+ref.primitive
      if(meshes.has(key))throw Error('Ambiguous source primitive')
      meshes.set(key,mesh)
    }
  })
  const slots=[]
  for(const row of groups){
    if(row.length!==8||!row.every(v=>Number.isSafeInteger(v)&&v>=0))return
    const [node,primitive,count,vertices]=row,key=node+':'+primitive
    const mesh=meshes.get(key)
    if(!mesh||!mesh.boundingBox||!count||mesh.count!==count||mesh.morphTexture||
      mesh.userData.siteBands||mesh.parent?.userData.siteBands||mesh.matrixWorld.getMaxScaleOnAxis()>1.00001)return
    meshes.delete(key)
    const {geometry:source,raycast}=mesh
    if(source.groups.length||source.drawRange.start||source.drawRange.count!==Infinity||
      source.attributes.position.count!==vertices||!(source.index?.array instanceof Uint16Array)||source.index.version)return
    const ids=expand(words,row,source.index.array)
    if(!ids)return
    const bounds=mesh.boundingBox.clone().applyMatrix4(mesh.matrixWorld)
    const far=new T.BufferGeometry()
    far.attributes=source.attributes
    far.boundingBox=source.boundingBox
    far.boundingSphere=source.boundingSphere
    far.setIndex(new T.BufferAttribute(ids,1))
    slots.push({mesh,source,far,bounds,raycast,pick:sourceRaycast(mesh),own:Object.hasOwn(mesh,'raycast')})
  }
  return slots
}

/** Static whole groups only. campusInterior has already measured all source
 * instances. Keep those bounds, matrices, shadow flags and picking at either
 * distance. An obsolete or corrupt recipe must not block the site itself. */
export function siteIndices(root:T.Group,asset:string,sha256:string,data:Recipe,screen:Screen){
  if(asset!==data.asset||sha256!==data.sha256||installed.has(root))return
  let slots
  try{slots=prepare(root,data)}catch{return}
  if(!slots)return
  const rows=slots
  installed.add(root)
  function restore(row:typeof rows[number]){
    row.mesh.geometry=row.source
    if(row.own)row.mesh.raycast=row.raycast
    else Reflect.deleteProperty(row.mesh,'raycast')
  }
  function release(){
    // SiteStream disposes the instances before collecting source geometries,
    // including aborted loads. Restore ownership before that collection.
    for(const row of rows){
      row.mesh.removeEventListener('dispose',release)
      if(row.mesh.geometry===row.far)restore(row)
      retireWithSource(row.source,row.far)
    }
    rows.length=0
    installed.delete(root)
  }
  for(const row of rows)row.mesh.addEventListener('dispose',release)
  return (camera:T.PerspectiveCamera)=>{
    // The certified 5 mm surface error should subtend at most 0.2 nominal
    // pixels. Use physical pixels and the live projection, including zoom.
    const m=camera.projectionMatrix.elements
    const x=screen.width*m[0],y=screen.height*m[5]
    const near=x>0&&y>0?Math.max(36,Math.max(x,y)*.5*.005/.2):Infinity
    for(const row of rows){
      const active=row.mesh.geometry===row.far
      const distant=row.bounds.distanceToPoint(camera.position)>near*(active?1:1.15)
      if(active===distant)continue
      if(distant){row.mesh.geometry=row.far;row.mesh.raycast=row.pick}
      else restore(row)
    }
  }
}
