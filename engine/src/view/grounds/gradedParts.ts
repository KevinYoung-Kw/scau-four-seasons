// SPDX-License-Identifier: MIT
import * as T from 'three'
import {refineSurface} from '../modelSource'
import type {GradedPart} from '../../content/relief'

// Keep source geometry immutable. Streaming can reuse the same GLB in a
// second mount, including a prior save without the terrain supplement.
const applied=new WeakMap<T.BufferGeometry,GradedPart>()

// Each lamp is a disconnected group within a signed, batched source.
// Keep the glass, pole and foot rigid, with the original face addresses.
function moveLamp(g:T.BufferGeometry,lamp:NonNullable<GradedPart['lamp']>){
  const [post,x,y,z,dx,dy,dz]=lamp,p=g.getAttribute('position'),index=g.index
  const start=post*360,end=start+360
  if(!index||index.count%3||p.count%360||start<0||end>p.count)throw Error('Changed lamp group')
  const occupied=new Set<number>()
  for(let i=0;i<index.count;i+=3){
    let inside=0
    for(let k=i;k<i+3;k++){
      const v=index.getX(k)
      if(v>=start&&v<end){occupied.add(v);inside++}
    }
    if(inside!==0&&inside!==3)throw Error('Shared lamp face')
  }
  if(occupied.size!==360)throw Error('Incomplete lamp group')
  let low=Infinity
  for(let i=start;i<end;i++)low=Math.min(low,p.getY(i))
  let u=0,h=0,v=0,count=0
  for(let i=start;i<end;i++)if(p.getY(i)<low+.001){
    u+=p.getX(i);h+=p.getY(i);v+=p.getZ(i);count++
  }
  if(count<10||!(Math.max(Math.abs(u*100/count-x),Math.abs(h*100/count-y),
    Math.abs(v*100/count-z))<=.501))throw Error('Changed lamp foot')
  for(let i=start;i<end;i++)
    p.setXYZ(i,p.getX(i)+dx*.01,p.getY(i)+dy*.01,p.getZ(i)+dz*.01)
}

/** The source keeps UV splits and normalised signed-byte normals. Small
 * faces round to zero if their area vectors accumulate in this attribute.
 * Accumulate unit vectors at shared positions in floating point, then
 * encode once. Do not average across the edge of a retaining skirt. */
function bankNormals(g:T.BufferGeometry,faces:number){
  const p=g.getAttribute('position'),normal=g.getAttribute('normal'),index=g.index
  if(!index||!normal||normal.itemSize!==3||index.count<3*faces)throw Error('Changed turf normals')
  const shared=new Map<string,T.Vector3>(),byVertex=new Map<number,T.Vector3>()
  const corner=(i:number)=>{
    let sum=byVertex.get(i)
    if(!sum){
      const key=p.getX(i)+'/'+p.getY(i)+'/'+p.getZ(i)
      sum=shared.get(key)
      if(!sum){sum=new T.Vector3();shared.set(key,sum)}
      byVertex.set(i,sum)
    }
    return sum
  }
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3()
  for(let i=0;i<faces*3;i+=3){
    const x=index.getX(i),y=index.getX(i+1),z=index.getX(i+2)
    a.fromBufferAttribute(p,x)
    b.fromBufferAttribute(p,y).sub(a)
    c.fromBufferAttribute(p,z).sub(a)
    const n=b.cross(c)
    if(!(n.y>0))throw Error('Folded turf face')
    n.normalize()
    corner(x).add(n);corner(y).add(n);corner(z).add(n)
  }
  for(let i=faces*3;i<index.count;i++)
    if(byVertex.has(index.getX(i)))throw Error('Turf shares its retaining skirt')
  for(const n of shared.values())n.normalize()
  for(const [i,n] of byVertex)normal.setXYZ(i,n.x,n.y,n.z)
  normal.needsUpdate=true
}

export function gradeParts(root:T.Object3D,asset:string,sha:string,edits:GradedPart[]){
  const parts=edits.filter(e=>e.asset===asset)
  if(!parts.length)return 0
  const groups=new Map<GradedPart,T.Mesh>()
  root.traverse(o=>{
    if(!(o instanceof T.Mesh))return
    const part=parts.find(p=>p.part===o.userData.name||p.part===o.name||p.part===o.parent?.userData.name)
    if(!part)return
    if(groups.has(part)||o instanceof T.InstancedMesh)throw Error('Ambiguous graded mesh '+part.part)
    groups.set(part,o)
  })
  const ready=new Map<T.Mesh,T.BufferGeometry>()
  for(const part of parts){
    const o=groups.get(part)
    if(!o||part.sha256!==sha)throw Error('Missing graded source '+asset+'/'+part.part)
    const g=o.geometry
    if(applied.get(g)===part)continue
    const pos=g.getAttribute('position')
    if(!pos||pos.count!==part.vertices||pos.itemSize!==3)throw Error('Different graded geometry')
    const copy=g.clone(),out=copy.getAttribute('position')
    if(part.lamp)moveLamp(copy,part.lamp)
    for(const [index,x,y,z,level] of part.rows){
      if(!(Math.abs(pos.getX(index)*1000-x)<=.501&&Math.abs(pos.getY(index)*1000-y)<=.501&&
           Math.abs(pos.getZ(index)*1000-z)<=.501))throw Error('Changed graded vertex '+part.part+'/'+index)
      out.setY(index,level*.001)
    }
    for(const [i,x,y,z,u,h,v]of part.weld??[]){
      if(!(Math.abs(pos.getX(i)*1000-x)<=.501&&Math.abs(pos.getY(i)*1000-y)<=.501&&
           Math.abs(pos.getZ(i)*1000-z)<=.501))throw Error('Changed bank seam')
      out.setXYZ(i,u*1e-6,h*1e-6,v*1e-6)
    }
    if(part.retired){
      // Keep face addresses stable for district picking and surfaceOrder.
      // Collapse covered triangles only in the local index, not in the
      // source or the common position buffer. No fragment is drawn.
      const [n,total]=part.retired,index=copy.index
      if(!index||index.count!==total*3||n>=total||n<1)throw Error('Changed covered road')
      const used=new Set<number>()
      for(let i=0;i<n*3;i++)used.add(index.getX(i))
      for(let i=n*3;i<index.count;i++)if(used.has(index.getX(i)))throw Error('Shared road remnant')
      for(let i=0;i<n*3;i+=3){
        index.setX(i+1,index.getX(i))
        index.setX(i+2,index.getX(i))
      }
      index.needsUpdate=true
    }
    if(part.bank)bankNormals(copy,part.bank[0])
    // The shared paint compiler withholds asphalt on steep triangles.
    // Re-enable only the newly level vertices selected by that same compiler.
    const deck=copy.getAttribute('surfaceDeck')
    if(part.asphalt&&deck){
      for(const i of part.asphalt){
        if(deck.getX(i)!==0)throw Error('Changed finish on graded vertex')
        deck.setX(i,7)
      }
      deck.needsUpdate=true
    }
    out.needsUpdate=true
    copy.computeBoundingBox()
    copy.computeBoundingSphere()
    applied.set(copy,part)
    ready.set(o,copy)
  }
  for(const [mesh,g]of ready){
    const count=(g.index?.count??g.getAttribute('position').count)/3
    const ids=count>65535?new Uint32Array(count):new Uint16Array(count)
    for(let i=0;i<count;i++)ids[i]=i
    refineSurface(mesh,g,ids)
  }
  return ready.size
}
