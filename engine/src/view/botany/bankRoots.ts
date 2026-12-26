// SPDX-License-Identifier: MIT
import type {BufferGeometry,Matrix4} from 'three'
import type {SurfaceData} from '../../content/surface'
import {families,family} from '../../content/landscape'

// Reuse the exact two wood meshes already resident in the renderer. The
// buried loops are open. A crown radius can vastly overestimate their span.
function bottom(g:BufferGeometry){
  const p=g.getAttribute('position'),loop:number[]=[]
  for(let k=0;k<p.count;k++)if(p.getY(k)<-.2)loop.push(p.getX(k),p.getY(k),p.getZ(k))
  return loop
}
const unknown=255
export function bankRoots(s:SurfaceData,wood:readonly BufferGeometry[]){
  const loops=families.map((_,k)=>bottom(wood[k]).concat(bottom(wood[k+families.length])))
  const depth=new Uint8Array(s.trees.length/6).fill(unknown)
  // Raised planters, replanted sites and neighbouring authors have their
  // own support. Do not extend wood underneath them into another level.
  if(s.saplings?.length)depth.fill(0,s.shape.trees)
  for(const site of s.layers?.cuts?.sites??[])for(const [index] of site.trees??[])depth[index]=0
  for(const {spec} of s.layers?.fit?.frontages??[])for(const [index] of spec.transplants??[])depth[index]=0
  for(const index of s.layers?.relief?.spec.reservedRows??[])depth[index]=0
  const {shape:{x:x0,z:z0,step},cols}=s
  const open=(u:number,v:number)=>!s.inBounds(u,v)||s.isWet(u,v)||
    s.omitted(Math.floor((v-z0)/step)*(cols-1)+Math.floor((u-x0)/step))
  const sample=(i:number,matrix:Matrix4)=>{
    const e=matrix.elements,x=e[12],y=e[13],z=e[14]
    if(open(x,z)||Math.abs(y-s.height(x,z))>.12)return 0
    const loop=loops[family(s.trees[i+5])]
    let gap=0
    for(let j=0;j<loop.length;j+=3){
      const a=loop[j],b=loop[j+1],c=loop[j+2]
      const u=x+e[0]*a+e[8]*c,v=z+e[2]*a+e[10]*c
      if(open(u,v))return 0
      gap=Math.max(gap,y+e[5]*b-s.height(u,v))
    }
    // Four centimetres of overlap on exposed ends. Quantise in the same
    // units as the colour and depth shaders. No change on buried loops.
    return gap>0?Math.min(254,Math.ceil(255*(gap+.04)/1.125)):0
  }
  return (i:number,matrix:Matrix4)=>{
    const k=i/6
    if(depth[k]===unknown)depth[k]=sample(i,matrix)
    return depth[k]
  }
}
