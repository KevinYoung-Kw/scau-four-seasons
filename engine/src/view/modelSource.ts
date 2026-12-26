// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {GLTF} from 'three/addons/loaders/GLTFLoader.js'
import type {WorldDef} from '../content/schema'
import {instanceLevel,sourceInstance,partitionSource} from './partitions'

type Link={object:string;pieces:string[];role:string;node?:string;host?:string}
type Export={schema:1;blend:string;collection:string;asset:string;links:Record<string,Link>}
type Author={blend:string;collection:string;object:string;pieces?:string[];role?:string;sha256?:string
  vertex?:number;prototype?:{collection:string;object:string}}
type Binding={part?:string;entity?:string;blender?:Author}
type Node={asset:string;node:string;nodeIndex:number;mesh?:number;primitive?:number;component?:string}
type Lookup=(ref:Node&{sha256:string;ordinal?:number;position?:number[]})=>Binding|undefined
type Span=[number,number,string]
function sourceRanges(data:unknown,faces:number):Span[]|undefined{
  if(!Array.isArray(data)||!data.length||data.length>Math.min(faces,65536))return
  let next=0
  for(const row of data){
    if(!Array.isArray(row)||row.length!==3||row[0]!==next||!Number.isSafeInteger(row[1])||row[1]<1||
      typeof row[2]!=='string'||!row[2]||row[2].length>100)return
    next+=row[1]
    if(next>faces)return
  }
  return next===faces?data:undefined
}
function partAt(spans:Span[]|undefined,face:number|undefined){
  if(!spans||face===undefined||!Number.isSafeInteger(face)||face<0)return
  let a=0,b=spans.length
  while(a<b){
    const m=(a+b)>>>1,[start,len,id]=spans[m]
    if(face<start)b=m
    else if(face>=start+len)a=m+1
    else return id
  }
}
type Original={sourceIds?:string[];spans?:Span[];ref:Node;root:T.Object3D;index:T.BufferAttribute|null;position?:T.BufferAttribute|T.InterleavedBufferAttribute
  binding?:Binding}
const origins=new WeakMap<T.Object3D,Original>()
const adapters=new WeakMap<T.Object3D,Lookup>()
type Derived={source:T.InstancedMesh;ordinal:number;component:string;entity:string}
const derived=new WeakMap<T.InstancedMesh,readonly Derived[]>()
/** A moving batch may split a single authored instance into several rigid
 * components. Preserve source ordinals independently of its live transforms. */
export function registerComponents(mesh:T.InstancedMesh,components:readonly Derived[]){
  if(mesh.count!==components.length||components.some(r=>r.ordinal<0||r.ordinal>=r.source.count))
    throw Error('Invalid derived instance mapping')
  derived.set(mesh,components)
}
// Replacement surfaces can subdivide a known triangle while retaining the
// exact authored parent. Bind to this mesh and these buffers, never GLTF extras.
type Children={detail:T.BufferGeometry;position:T.BufferAttribute|T.InterleavedBufferAttribute;
  index:T.BufferAttribute|null;parents:Uint16Array|Uint32Array}
const children=new WeakMap<T.Mesh,Children>()
export function refineSurface(mesh:T.Mesh,detail:T.BufferGeometry,parents:Uint16Array|Uint32Array){
  const prev=mesh.geometry
  const faces=(prev.index?.count??prev.getAttribute('position').count)/3
  const position=detail.getAttribute('position')
  const registered=origins.get(mesh)
  if(mesh instanceof T.InstancedMesh||children.has(mesh)||prev===detail||!position||
    registered&&(prev.index!==registered.index||prev.getAttribute('position')!==registered.position)||
    (detail.index?.count??position.count)!==parents.length*3||!parents.length||!Number.isInteger(faces)||
    parents.some(n=>n>=faces))throw Error('Invalid surface subdivision')
  children.set(mesh,{detail,position,index:detail.index,parents:parents.slice()})
  mesh.geometry=detail
}

const overlays=new WeakMap<T.Mesh,(face:number)=>T.Object3D|undefined>()

/** Legacy sources can add a digest-checked lookup, without embedding
 * campus-specific rules or a second world catalogue in the picker. */
export function registerLookup(root:T.Object3D,fn:Lookup){adapters.set(root,fn)}
/** Generated overlays can identify their authored attachment per face. */
const attachments=new WeakMap<T.Mesh,{source:T.Mesh;id:string}>()
export function registerOverlay(mesh:T.Mesh,fn:(face:number)=>T.Object3D|undefined){overlays.set(mesh,fn)}
/** A trim detail can belong to an entire signed component, with no one-to-one
 * parent triangle. Never supply its own face numbers as exported addresses. */
export function registerFitting(mesh:T.Mesh,source:T.Mesh,start:number,count:number){
  registerOverlay(mesh,()=>source)
  const span=origins.get(source)?.spans?.find(([at,n])=>start===at&&count===n)
  if(span)attachments.set(mesh,{source,id:span[2]})
}

/** Run once before any batching. Keep only node addresses, exported links
 * and references to the original triangle buffers; never retain GLTFParser,
 * an entire uncompressed GLB, or a generated pack's duplicated definition. */
export function registerModel(asset:string,glb:GLTF,generated:boolean){
  const {scene,parser}=glb,doc=parser.json
  const meta:Export|undefined=generated?glb.asset.extras?.wushan:undefined
  const bindings=new Map<string,Binding>()
  if(meta?.schema===1&&meta.asset===asset){
    for(const [part,link] of Object.entries(meta.links))if(link.node){
      bindings.set(link.node,{part,entity:link.host??part,
        blender:{blend:meta.blend,collection:meta.collection,object:link.object,pieces:link.pieces,role:link.role}})
    }
  }
  scene.traverse(o=>{
    const own=parser.associations.get(o) as {nodes?:number;primitives?:number}|undefined
    if(!(o instanceof T.Mesh)&&own?.nodes===undefined)return
    let branch=o,id=own?.nodes
    while(id===undefined&&branch.parent){
      branch=branch.parent;id=parser.associations.get(branch)?.nodes
    }
    if(id===undefined)return
    const src=doc.nodes[id],node=src.name??'#'+id,mesh=src.mesh
    let primitive=own?.primitives
    // GLTFLoader replaces the primitive meshes of EXT_mesh_gpu_instancing.
    // The clones lose their primitive association but preserve child order.
    if(primitive===undefined&&o instanceof T.Mesh&&mesh!==undefined){
      const count=doc.meshes[mesh].primitives.length
      if(count===1)primitive=0
      else if(o.parent===branch&&branch.children.indexOf(o)<count)primitive=branch.children.indexOf(o)
    }
    const ref:Node={asset,node,nodeIndex:id,mesh,primitive,component:src.extras?.ws_part}
    const g=o instanceof T.Mesh?o.geometry as T.BufferGeometry:undefined
    // Optional object IDs survive GPU instancing and draw-list compaction.
    // This is provenance only. A model cannot grant a command target.
    const ids=src.extras?.sourceIds
    const sourceIds=Array.isArray(ids)&&ids.length===(o instanceof T.InstancedMesh?o.count:1)&&
      ids.every(id=>typeof id==='string'&&id.length>0&&id.length<=100)?ids:undefined
    // A joined static mesh can retain a precise link to every original
    // object. Only a complete partition of this primitive is meaningful.
    const spans=g&&!(o instanceof T.InstancedMesh)&&doc.meshes[mesh]?.primitives?.length===1?
      sourceRanges(src.extras?.sourceSpans,(g.index?.count??g.getAttribute('position')?.count??0)/3):undefined
    origins.set(o,{ref,sourceIds,spans,root:scene,index:g?.index??null,position:g?.getAttribute('position'),binding:bindings.get(node)})
  })
}

type Face={a:number;b:number;c:number}
/** Match static index variants to the original primitive, before partitioning.
 * Loader extras and mutable display names are not proof of its identity. */
export function sourcePrimitive(mesh:T.Mesh){
  const r=origins.get(mesh)
  if(r&&r.index===mesh.geometry.index&&r.position===mesh.geometry.getAttribute('position'))return r.ref
}

// pick() keeps the face but wraps the intersection. Only a face obtained with
// the original buffers can use the unfiltered GLB ordinal after restoring a draw.
const sourceFaces=new WeakMap<Face,T.Mesh>()
export function sourceRaycast(mesh:T.InstancedMesh):T.InstancedMesh['raycast']{
  const {geometry,raycast}=mesh
  return (ray,out)=>{
    const display=mesh.geometry,start=out.length
    mesh.geometry=geometry
    try{raycast.call(mesh,ray,out)}finally{mesh.geometry=display}
    for(let i=start;i<out.length;i++){
      const face=out[i].face
      if(face)sourceFaces.set(face,mesh)
    }
  }
}
function originalTriangle(index:T.BufferAttribute|null,{a,b,c}:Face){
  if(!index)return a%3===0&&b===a+1&&c===a+2?a/3:undefined
  // Only inspect a changed buffer, only on an explicit pick. A partition
  // reorders source triples, whereas a decimator can invent new triangles.
  let match:number|undefined
  for(let k=0;k<index.count;k+=3){
    if(index.getX(k)!==a||index.getX(k+1)!==b||index.getX(k+2)!==c)continue
    if(match!==undefined)return
    match=k/3
  }
  return match
}

export function modelHit(def:WorldDef,mesh:T.Mesh,hit:{face:Face;faceIndex?:number|null;instanceId?:number}){
  const instanced=mesh instanceof T.InstancedMesh&&hit.instanceId!==undefined
  const draw=instanced?sourceInstance(mesh,hit.instanceId!):undefined
  const component=instanced&&draw!==undefined?derived.get(instanceLevel(mesh)?.source??mesh)?.[draw]:undefined
  const ordinal=component?.ordinal??draw
  const tier=instanced?instanceLevel(mesh):undefined
  const overlay=overlays.get(mesh)?.(hit.faceIndex??-1)
  const source=overlay??component?.source??tier?.source??mesh
  const fitting=overlay&&attachments.get(mesh)
  const original=origins.get(source)
  if(!original)return
  const {root,ref,index}=original,asset=def.models[ref.asset]
  if(!asset)return
  const position=instanced?new T.Vector3().setFromMatrixPosition(
    new T.Matrix4().fromArray((component?.source??mesh).instanceMatrix.array,(component?.ordinal??hit.instanceId!)*16)).toArray():undefined
  const {sha256,path}=asset
  const binding=original.binding??adapters.get(root)?.({...ref,ordinal,position,sha256})
  const changed=index!==mesh.geometry.index&&sourceFaces.get(hit.face)!==mesh
  const custom=overlay||component||tier?.kind==='detail'||!tier&&original.position!==mesh.geometry.getAttribute('position')
  const child=custom&&!overlay&&!instanced&&children.get(mesh)
  let parent:number|undefined
  if(child&&child.position===mesh.geometry.getAttribute('position')&&child.index===child.detail.index){
    const triangle=child.detail===mesh.geometry?hit.faceIndex:
      child.detail===partitionSource(mesh.geometry)?originalTriangle(child.index,hit.face):undefined
    if(triangle!=null)parent=child.parents[triangle]
  }
  const face=custom?parent:changed?originalTriangle(index,hit.face):hit.faceIndex??undefined
  const level=overlay?'overlay':tier?.kind??(custom?'detail':changed?'filtered':'source')
  return {
    entity:component?.entity??binding?.entity,
    part:component?.entity??binding?.part,
    blender:binding?.blender,
    glb:{...ref,sourceId:fitting?.source===source?fitting.id:partAt(original.spans,face)??original.sourceIds?.[ordinal??0],component:component?.component??ref.component,path,sha256,level,ordinal,position,face}
  }
}
