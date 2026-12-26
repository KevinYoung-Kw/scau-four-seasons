// SPDX-License-Identifier: MIT
import type {SurfaceData} from '../../content/surface'
import {courtApron} from '../../content/courtBeds'
import type {Fragment} from '../pageGeometry'

/** Reconstruct just the signed split decisions. Commands address the active
 * triangles after old tree, verge and track edits. Each split adds pairs,
 * so every pick still resolves to its original Blender triangle. */
export function soilFans(s:SurfaceData,key:string,chunk:number,fragment:number,part:Fragment,
    p:Int16Array,ink:Uint8Array,parents?:Uint32Array){
  const data=s.layers?.relief?.fan(key,chunk)
  if(!data)return
  const [,,,original,before,extra,edits,seams]=data,[n,x,y,z,q,kind]=part
  if(n!==original||data[2]!==fragment||q>.002||kind!==0||before*9!==p.length||before*12!==ink.length||
     n+2*(parents?.length??0)!==before)throw Error('Stale relief mesh '+key+'/'+chunk)
  const out=new Int16Array((before+extra)*9),colour=new Uint8Array((before+extra)*12)
  const ids=new Uint32Array((before+extra-n)/2)
  out.set(p);colour.set(ink)
  if(parents)ids.set(parents)
  const fan=new Int16Array(30)
  const sample=(k:number,u:number,v:number)=>{
    // Every page can represent the 2 mm lattice. Resolve a canonical
    // edge in world space, independent of its direction and local origin.
    const east=Math.round((x+u*q)*500)/500,south=Math.round((z+v*q)*500)/500
    const a=Math.round((east-x)/q),b=Math.round((south-z)/q)
    const level=Math.round((s.height(east,south)-.005)*500)/500
    const c=Math.round((level-y)/q)
    if(Math.max(Math.abs(a),Math.abs(b),Math.abs(c))>=32768)throw Error('Relief fan overflow')
    fan[k]=a;fan[k+1]=c;fan[k+2]=b
  }
  let end=before
  for(const v of edits){
    const i=Math.floor(v/8),at=9*i,paint=12*i
    const code=ink[paint+3]
    if(code!==4&&code!==7&&code!==8)throw Error('Non-soil relief fan')
    const parent=i<n?i:parents![Math.floor((i-n)/2)]
    let limit=0
    for(let j=0;j<3;j++){
      const a=at+j*3,b=at+(j===2?0:j*3+3)
      fan[limit++]=p[a];fan[limit++]=p[a+1];fan[limit++]=p[a+2]
      if(v&(1<<j)){
        sample(limit,(2*p[a]+p[b])/3,(2*p[a+2]+p[b+2])/3)
        sample(limit+3,(p[a]+2*p[b])/3,(p[a+2]+2*p[b+2])/3)
        limit+=6
      }
    }
    sample(limit,(p[at]+p[at+3]+p[at+6])/3,(p[at+2]+p[at+5]+p[at+8])/3)
    for(let j=0;j<limit;j+=3){
      const t=j===0?i:end++
      if(t>=before)ids[Math.floor((t-n)/2)]=parent
      const a=t*9,b=(j+3)%limit
      for(let u=0;u<3;u++){
        out[a+u]=fan[j+u];out[a+3+u]=fan[b+u];out[a+6+u]=fan[limit+u]
      }
      colour.set(ink.subarray(paint,paint+12),12*t)
    }
  }
  for(const [i,expected,patch,paving]of seams){
    const k=9*i,paint=12*i,code=ink[paint+3]
    // Surveyed shoreline cuts also own their untextured paving and
    // stone coping. Never edit a facade, a water face or a mixed palette.
    const apron=code===0&&((ink[paint]===181&&ink[paint+1]===173&&ink[paint+2]===153)||
      (ink[paint]===179&&ink[paint+1]===171&&ink[paint+2]===146))&&
      ink.subarray(paint+4,paint+12).every((v,j)=>v===ink[paint+j%4])
    const court=code===0&&!apron&&!paving&&s.layers?.relief?.spec?.terraces&&
      courtApron(key,chunk,i,x,y,z,q,expected,patch,ink,paint)
    if(!apron&&!court&&code!==4&&code!==7&&code!==8||!expected.every((v,j)=>p[k+j]===v))
      throw Error('Stale seam '+key+'/'+chunk+'/'+i)
    const parent=i<n?i:parents![Math.floor((i-n)/2)]
    if(!patch.length){
      // Retain the immutable parent ordinal, but rasterise no obsolete face.
      out.copyWithin(k+3,k,k+3)
      out.copyWithin(k+6,k,k+3)
      continue
    }
    for(let j=0;j<patch.length;j+=9){
      const t=j===0?i:end++
      if(t>=before)ids[Math.floor((t-n)/2)]=parent
      for(let a=0;a<9;a++)out[t*9+a]=patch[j+a]
      if(paving)colour.set([181,173,153,0,181,173,153,0,181,173,153,0],12*t)
      else if(j)colour.set(ink.subarray(paint,paint+12),12*t)
      if(apron&&!paving&&ink[paint]===179){
        // Reuse the existing stone slab finish, including rain and light.
        for(let u=3;u<12;u+=4)colour[t*12+u]=88
      }
    }
  }
  if(end!==before+extra)throw Error('Relief fan reservation mismatch')
  // An in-place grade edit may share a chunk with a filtered tree.
  // It creates no child faces. An empty address array would incorrectly
  // claim the whole chunk and prevent the planting index from loading.
  return {position:out,ink:colour,parents:ids.length?ids:undefined,extra}
}
