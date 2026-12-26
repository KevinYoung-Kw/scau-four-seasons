// SPDX-License-Identifier: MIT
// Sparse per-vertex order for *intersecting* coplanar patches. The original
// indexed mesh, geometry, texture coordinates, shadows and pick IDs survive.
import * as T from 'three'
import {displayInk,type Card} from './displayInk'
import {decodeBase64} from '../app/base64'
import {takeArt} from './modelArt'

type Patch={node:string;material:string;primitive:number;vertices:number;faces:number;runs:string}
export type OrderBook=Record<string,{sha256:string;parts:Patch[];screens?:Card[]}>
const applied=new WeakSet<T.Mesh>()

export function decodeOrder(encoded:string,vertices:number){
  if(!Number.isSafeInteger(vertices)||vertices<=0||vertices>10_000_000||!encoded||encoded.length>vertices*8)
    throw Error('Invalid campus face order')
  const raw=decodeBase64(encoded),out=new Int8Array(vertices)
  let i=0,at=0
  function next(){
    let n=0
    for(let place=1;place<=2**21;place*=128){
      if(i===raw.length)break
      const byte=raw[i++]
      n+=(byte&127)*place
      if(byte<128)return n
    }
    throw Error('Truncated campus face order')
  }
  while(i<raw.length){
    const first=at+next(),word=next(),rank=(word&15)-7
    at=first+1+(word>>>4)
    if(at>vertices||rank>7||!rank)throw Error('Out of range campus face order')
    out.fill(rank,first,at)
  }
  return out
}

function ordered(base:T.MeshStandardMaterial){
  const m=base.clone(),old=base.onBeforeCompile,key=base.customProgramCacheKey()+'-campus-order-v1'
  m.customProgramCacheKey=()=>key
  m.onBeforeCompile=(s,r)=>{
    old.call(m,s,r)
    // One depth step in 24-bit normalised device coordinates. Limit the
    // physical separation as distance grows. Nothing moves in world space.
    s.vertexShader='attribute float surfaceOrder;\n'+s.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
    float z2=max(.0025,mvPosition.z*mvPosition.z);
    float spacing=max(4.0*1.1920928955e-7,.000115*abs(projectionMatrix[3][2])/z2);
    float taper=min(1.,1250./z2);
    gl_Position.z+=gl_Position.w*clamp(surfaceOrder,-2.5,2.5)*spacing*taper;`)
  }
  return m
}
export function orderSurfaces(root:T.Object3D,asset:string,digest:string,book?:OrderBook){
  const plan:OrderBook[string]|undefined=book?book[asset]:takeArt(root)
  if(!plan||plan.sha256!==digest)return 0
  if(plan.screens)displayInk(root,plan.screens)
  const groups=new Map<string,Patch[]>()
  for(const p of plan.parts){
    if(!groups.has(p.node))groups.set(p.node,[])
    groups.get(p.node)!.push(p)
  }
  const materials=new Map<T.MeshStandardMaterial,T.MeshStandardMaterial>()
  let count=0
  root.traverse(o=>{
    if(!(o instanceof T.Mesh)||applied.has(o))return
    const g=o.geometry,m=o.material
    if(!(m instanceof T.MeshStandardMaterial)||m.transparent||!g.index)return
    const options=groups.get(o.userData.name)??groups.get(o.parent?.userData.name)??groups.get(o.name)
    const p=options?.find(a=>a.material===m.name&&g.index!.count===a.faces*3&&g.getAttribute('position').count===a.vertices)
    if(!p)return
    if(!g.hasAttribute('surfaceOrder'))g.setAttribute('surfaceOrder',new T.BufferAttribute(decodeOrder(p.runs,p.vertices),1))
    if(!materials.has(m))materials.set(m,ordered(m))
    o.material=materials.get(m)!
    applied.add(o)
    count++
  })
  return count
}
