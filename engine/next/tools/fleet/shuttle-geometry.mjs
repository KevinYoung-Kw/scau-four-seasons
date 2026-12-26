// SPDX-License-Identifier: MIT
// Source geometry and exported derivatives of these models are GPL-3.0-only.
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {tsImport} from 'tsx/esm/api'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

export const hash=b=>createHash('sha256').update(b).digest('hex')
export const V=(...v)=>new T.Vector3(...v)
export const a=v=>v.toArray()
export function bounds(p){
  const box=new T.Box3().setFromPoints(p)
  return {box,min:box.min,max:box.max,mid:box.getCenter(V()),size:box.getSize(V())}
}
export function points(g){
  const p=g.attributes.position
  return Array.from({length:p.count},(_,i)=>V().fromBufferAttribute(p,i))
}
// The cart is authored as millimetre tube paths, revolved profiles and
// plates. Consume only that drawing and the MIT tessellator. The legacy
// vehicle module and its handling, grip, hinge or radius data are unused.
async function cartArt(d){
  const {pipework}=await tsImport('../../../src/view/art/pipework.ts',import.meta.url)
  const mesh=pipework(d.surfaces)
  const zero=[0,0,0],scene=new T.Group()
  const rings=d.body.filter(t=>t.name==='Basket belts')
  const base=bounds(rings.flatMap(t=>t.points.map(q=>V(...q))))
  const bottom=base.min.z,outer=base.max.x
  function panel(name,p){
    const side=p.y>base.mid.y?2:3
    if(name==='Basket bumpers')return 1
    if(name==='Basket corners')return p.x>base.mid.x?1:0
    if(p.z<=bottom+.1)return 0
    if(name==='Basket runners')return 1
    if(name==='Basket ribs')return side
    if(name!=='Basket belts')return 0
    // Split each perimeter tube near its corner arcs, along existing rings.
    const f=(p.z-bottom)/base.size.z
    const front=outer-(1-f)*(outer-rings[0].points[1][0])
    const rear=base.min.x+(1-f)*(rings[0].points[0][0]-base.min.x)
    if(p.x-rear<8)return 0
    return front-p.x<14?1:side
  }
  scene.add(mesh('Chassis',zero,d.body,panel),mesh('Basketrear',zero,d.flap))
  for(const [key,[forward,left,angle]] of Object.entries(d.swivels)){
    // Rigid placement from drawing coordinates only. Both shell and tyre
    // already encode axle offset in their profiles.
    for(const [label,drawing] of [['Swivel',d.fork],['Hub',d.wheel]]){
      const node=mesh(label+key,zero,drawing)
      node.position.set(-left*.001,0,-forward*.001)
      node.rotation.y=angle*Math.PI/180
      scene.add(node)
    }
  }
  return scene
}
export async function flatten(id){
  const cart=id==='cart'
  const source=cart?'art/vehicles/campus-cart.json':'public/models/'+id+'.glb.gz'
  const bytes=readFileSync(source)
  const root=cart?await cartArt(JSON.parse(bytes)):
    (await new GLTFLoader().parseAsync(Uint8Array.from(gunzipSync(bytes)).buffer,'')).scene
  const parts={}
  root.updateMatrixWorld(true)
  const hull=new T.Box3()
  root.traverse(m=>{
    if(!m.isMesh)return
    // Shipping the open webbing only. The alternative closed state is
    // collapsed in the source model and cannot be used as an occupant rig.
    if(m.name.endsWith('Closed'))return
    const geometry=m.geometry.clone().applyMatrix4(m.matrixWorld).rotateY(Math.PI)
    geometry.computeBoundingBox()
    hull.union(geometry.boundingBox)
    const label=m.name.replaceAll('.','')
    const mat=m.material
    if(cart){
      const tex=mat.roughnessMap.image,uv=geometry.attributes.uv
      const channel=new Uint8Array(uv.count*2)
      for(let i=0;i<uv.count;i++){
        const k=Math.floor(uv.getX(i)*tex.width)*4
        channel.set(tex.data.subarray(k+1,k+3),2*i)
      }
      geometry.setAttribute('_ws_pbr',new T.BufferAttribute(channel,2,true))
    }
    assert(!parts[label])
    parts[label]={geometry,material:{roughness:cart?.33:mat.roughness,metalness:cart?.33:mat.metalness,alpha:mat.transparent?mat.opacity:1}}
  })
  const origin=hull.getCenter(V())
  origin.y=hull.min.y
  for(const p of Object.values(parts)){
    p.geometry.translate(-origin.x,-origin.y,-origin.z)
    p.points=points(p.geometry)
    Object.assign(p,bounds(p.points))
  }
  return {id,source,sourceSHA256:hash(bytes),parts,dimension:hull.getSize(V())}
}
// Weld seams for analysis only. Index buffers, split normals, finish and colour
// stay independent in the retained static surfaces.
export function islands(part){
  const {points:p,geometry:g}=part
  const labels=Int32Array.from({length:p.length},(_,i)=>i)
  const find=i=>{
    while(labels[i]!==i){labels[i]=labels[labels[i]];i=labels[i]}
    return i
  }
  const map=new Map()
  for(const [i,v] of p.entries()){
    const k=a(v).map(x=>Math.round(x*1e5)).join(',')
    if(map.has(k))labels[i]=map.get(k)
    else map.set(k,i)
  }
  const index=g.index.array
  for(let i=0;i<index.length;i+=3){
    const src=find(index[i])
    labels[find(index[i+1])]=src
    labels[find(index[i+2])]=src
  }
  const records=new Map()
  for(let i=0;i<p.length;i++){
    const k=find(i)
    if(!records.has(k))records.set(k,[])
    records.get(k).push(p[i])
  }
  return [...records.values()].map(q=>({points:q,...bounds(q)}))
}
