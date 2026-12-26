// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {Vec} from '../../content/schema'
import type {SurfaceData} from '../../content/surface'
import type {ReliefSpan} from '../../content/relief'
import type {Fragment} from '../pageGeometry'

export function spanReserve(page:string,span?:ReliefSpan){
  return span?.page===page?span.count*9+4:0
}

/** The same world-space triangles drive the perspective view and travel
 * projection. A contact strip alone would omit both curbs and paint. */
export function spanFaces(s:SurfaceData,span:ReliefSpan,face:(a:Vec,b:Vec,c:Vec,rgb:number[])=>void){
  const [a,b,c,d]=span.seams
  const row=s.pages.get(s.cell(a[0],a[2]))?.find(r=>r.key===span.key)
  if(!row)throw Error('Missing span support')
  const active=s.triangles(row)
  const mix=(p:Vec,r:Vec,t:number):Vec=>[p[0]+t*(r[0]-p[0]),p[1]+t*(r[1]-p[1]),p[2]+t*(r[2]-p[2])]
  const drop=(p:Vec,h:number):Vec=>[p[0],p[1]-h,p[2]]
  const quad=(a:Vec,b:Vec,c:Vec,d:Vec,rgb:number[])=>{face(a,b,c,rgb);face(c,b,d,rgb)}
  const near=(at:number,p:Vec)=>p.every((v,i)=>Math.abs(v-active[at+i])<.0051)
  const last=(span.count-2)*9
  if(!near(0,a)||!near(3,b)||!near(last+6,c)||!near(last+15,d))throw Error('Separated bank seam')
  const curb=[143,139,125],joint=[89,79,59],slab=[170,148,122]
  const bands=[0,.055,.064,.936,.945,1]
  const swatches=[curb,joint,slab,joint,curb]
  let u=a,v=b
  const point=(at:number):Vec=>[active[at],active[at+1],active[at+2]]
  for(let k=0;k<span.count*9;k+=18){
    const m=k===last?c:point(k+6),n=k===last?d:point(k+15)
    for(let i=0;i<5;i++)quad(mix(u,v,bands[i]),mix(u,v,bands[i+1]),
      mix(m,n,bands[i]),mix(m,n,bands[i+1]),swatches[i])
    // The exposed edges return below the water line. There is no solid
    // underneath, so the stream and its physical channel stay independent.
    for(const [p,r] of [[m,u],[v,n]]){
      quad(p,r,drop(p,.035),drop(r,.035),curb)
      quad(drop(p,.035),drop(r,.035),drop(p,.21),drop(r,.21),[98,94,78])
    }
    u=m;v=n
  }
  for(const [p,r] of [[a,b],[d,c]])quad(p,r,drop(p,.21),drop(r,.21),[123,114,92])
}

/** Stream with the actual bank fragment. The first 2n contact faces form a
 * strip, followed by n existing apron faces that must never be drawn twice.
 * Use the exact bank millimetres at the two cuts instead of rounding again. */
export function crossing(s:SurfaceData,page:string,chunk:number,fragment:number,part:Fragment,material:T.Material){
  const span=s.layers?.relief?.spec.span
  if(!span||span.page!==page||span.chunk!==chunk)return
  const [size,x,y,z,q,paint]=part
  if(paint!==0||fragment!==span.fragment||span.faces.some(i=>i>=size))
    throw Error('Stale bank fragment')
  const pos:number[]=[],ink:number[]=[]
  const face=(a:Vec,b:Vec,c:Vec,rgb:number[])=>{
    for(const p of [a,b,c]){
      pos.push((p[0]-x)/q,(p[1]-y)/q,(p[2]-z)/q)
      ink.push(...rgb,0)
    }
  }
  spanFaces(s,span,face)
  const count=pos.length/9
  if(count!==spanReserve(page,span))throw Error('Relief geometry budget')
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geometry.setAttribute('ink',new T.Uint8BufferAttribute(ink,4,true))
  geometry.computeBoundingBox()
  const mesh=new T.Mesh(geometry,material)
  mesh.receiveShadow=true
  mesh.name=span.key
  mesh.userData.crossing={contact:span.key,way:span.way,channel:span.channel,page,chunk,fragment,
    apronFaces:span.faces,sha256:s.layers!.relief!.file.sha256}
  return {mesh,count,bytes:pos.length*4+ink.length}
}
