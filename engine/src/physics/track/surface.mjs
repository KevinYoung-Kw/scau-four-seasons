// SPDX-License-Identifier: MIT
// Cut indexed, coloured meshes along physical break stations. Interpolate
// original vertex attributes and share every new point along an edge. No
// triangle is left attached across a failed joint.
import * as T from 'three'
const {abs,min,max}=Math

function data(g){
  const values={}
  for(const [name,a] of Object.entries(g.attributes)){
    const row=values[name]={n:a.itemSize,array:[]}
    for(let j=0;j<a.count;j++)for(let k=0;k<row.n;k++)row.array.push(a.getComponent(j,k))
  }
  const p=values.position.array,edges=new Map()
  function interpolate(a,b,t,cut){
    if(t<1e-7)return a
    if(t>1-1e-7)return b
    const key=(min(a,b)*4194304+max(a,b))*64+cut
    if(edges.has(key))return edges.get(key)
    const id=p.length/3
    edges.set(key,id)
    for(const {n,array} of Object.values(values)){
      for(let k=0;k<n;k++)array.push(array[a*n+k]*(1-t)+array[b*n+k]*t)
    }
    return id
  }
  function bake(indices,target=null){
    const out=target||new T.BufferGeometry()
    const map=new Map()
    if(!target){
      indices=indices.map(j=>{
        if(!map.has(j))map.set(j,map.size)
        return map.get(j)
      })
    }
    for(const [name,{n,array}] of Object.entries(values)){
      const raw=target?array:[]
      if(!target)for(const j of map.keys())for(let k=0;k<n;k++)raw.push(array[n*j+k])
      out.setAttribute(name,new T.Float32BufferAttribute(raw,n))
    }
    out.setIndex(indices)
    if(out.attributes.normal)out.normalizeNormals()
    return out
  }
  // Longest-edge bisection. The decision for a shared edge depends only
  // on its end points, including at material boundaries.
  function refine(indices,limit){
    const out=[]
    function error(i,j){
      const a=3*i,b=3*j
      const x=p[a]-p[b],y=p[a+1]-p[b+1],z=p[a+2]-p[b+2]
      const maxLen=typeof limit==='number'?limit:limit(p,a,b)
      return (x*x+y*y+z*z)/(maxLen*maxLen)
    }
    function split(a,b,c,depth){
      if(a===b||b===c||a===c)return
      const ab=error(a,b),bc=error(b,c),ca=error(c,a)
      if(depth>=18||max(ab,bc,ca)<=1){out.push(a,b,c);return}
      if(bc>ab&&bc>=ca)[a,b,c]=[b,c,a]
      else if(ca>ab&&ca>bc)[a,b,c]=[c,a,b]
      const middle=interpolate(a,b,.5,0)
      split(a,middle,c,depth+1)
      split(middle,b,c,depth+1)
    }
    for(let i=0;i<indices.length;i+=3)split(indices[i],indices[i+1],indices[i+2],0)
    return out
  }
  return {p,bake,refine,interpolate}
}

export function frontWing(g,ids,seam,box,root){
  const {p,interpolate,refine,bake}=data(g)
  const groups=Array.from({length:9},()=>[])
  function clip(polygon,boundary,direction){
    const result=[]
    let a=polygon.at(-1)
    for(const b of polygon){
      const start=(p[3*a]-boundary)*direction,end=(p[3*b]-boundary)*direction
      if(start*end<0)result.push(interpolate(a,b,start/(start-end),(boundary<0?1:2)+(abs(boundary)===root?2:0)))
      if(end>=0)result.push(b)
      a=b
    }
    return result
  }
  function triangles(row,polygon){
    for(let i=2;i<polygon.length;i++)groups[row].push(polygon[0],polygon[i-1],polygon[i])
  }
  for(let j=0;j<ids.length;j+=3){
    const a=ids[j],b=ids[j+1],c=ids[j+2]
    // Preserve the four separate aerodynamic blades and their trailing
    // strips. They have their own pivots even after the spar tears.
    const bounds=box(a)
    if(bounds.max.x-bounds.min.x>.63&&bounds.min.y>.11){
      const upper=bounds.max.z> -2.25
      groups[(upper?3:5)+(bounds.min.x>0?1:0)].push(a,b,c)
      continue
    }
    const lo=min(p[3*a],p[3*b],p[3*c]),hi=max(p[3*a],p[3*b],p[3*c])
    const tri=[a,b,c]
    if(lo>=-root&&hi<=root)groups[0].push(a,b,c)
    else if(hi<=-seam)groups[1].push(a,b,c)
    else if(lo>=seam)groups[2].push(a,b,c)
    else{
      if(lo< -root)triangles(7,clip(clip(tri,-seam,1),-root,-1))
      if(hi>root)triangles(8,clip(clip(tri,root,1),seam,-1))
      if(lo<root&&hi> -root)triangles(0,clip(clip(tri,-root,1),root,-1))
      if(lo< -seam)triangles(1,clip(tri,-seam,-1))
      if(hi>seam)triangles(2,clip(tri,seam,1))
    }
  }
  return groups.map(ids=>bake(refine(ids,.039)))
}

export function supportSkin(g,limit){
  const {refine,bake}=data(g)
  return bake(refine(g.index.array,limit),g)
}
// Carve panels out of a connected body without deleting faces at the
// boundary. Split a crossing triangle on both sides of a clip line. All
// UVs, normals and vertex colour seams use the same interpolants.
// Rebuild the exposed laminate using the actual edge loop of the cut.
// Recess the central web, then expose several narrow carbon plies at the
// lip. Each point is bound to the same deforming field as the nose.
function tornFace(edges,key){
  const p=[],color=[],ids=[]
  let low=Infinity,high=-Infinity,back=-Infinity
  for(const v of edges){
    low=min(low,v[1]);high=max(high,v[1]);back=max(back,v[2])
  }
  const y=(low+high)*.5,small=key==='tip'
  for(let i=0;i<edges.length;i+=2){
    const a=edges[i],b=edges[i+1]
    const f=1+.31*Math.sin(563*(a[0]+a[1]))
    for(const [r,d,value] of [[1,0,.021],[.958,.002,.092],[.92,.003,.018],
      [.89,.006,.046],[.81,.013,.013],[.74,.018,.028],[.69,.033,.009],[0,.052,.007]]){
      const j=p.length/3
      for(const q of [a,b]){
        p.push(q[0]*r,y+(q[1]-y)*r,q[2]*r+back*(1-r)+(small?.56:1)*d)
        const v=f*value
        color.push(v*.93,v,v*1.09)
      }
      if(r<1)ids.push(j-2,j-1,j,j,j-1,j+1)
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(p,3))
  g.setAttribute('color',new T.Float32BufferAttribute(color,3))
  g.setIndex(ids)
  g.computeVertexNormals()
  const m=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,metalness:.13,
    roughness:.67,side:T.DoubleSide}))
  m.userData.sectionEnd=key
  m.name='fracture-'+key
  m.castShadow=m.receiveShadow=true
  m.visible=m.frustumCulled=false
  return m
}

export function cutCovers(g,kept,rules,protectedIds=[]){
  if(!kept.length||!rules.length)return []
  const {p,interpolate,bake}=data(g)
  const rows=[]
  let current=kept,tag=4
  function partition(input,fn,rim){
    const out=[],inside=[],key=tag++
    function fan(ids,a){
      for(let j=2;j<a.length;j++)ids.push(a[0],a[j-1],a[j])
    }
    for(let i=0;i<input.length;i+=3){
      const a=input[i],b=input[i+1],c=input[i+2]
      const x=fn(p[3*a],p[3*a+1],p[3*a+2]),y=fn(p[3*b],p[3*b+1],p[3*b+2]),z=fn(p[3*c],p[3*c+1],p[3*c+2])
      if(min(x,y,z)>=0){inside.push(a,b,c);continue}
      if(max(x,y,z)<=0){out.push(a,b,c);continue}
      const u=[],v=[]
      let l=c,d=z
      for(const [j,s] of [[a,x],[b,y],[c,z]]){
        if(s*d<0){
          const mid=interpolate(l,j,d/(d-s),key)
          u.push(mid);v.push(mid)
          if(rim)rim.push([p[mid*3],p[mid*3+1],p[mid*3+2]])
        }
        if(s>=0)u.push(j)
        if(s<=0)v.push(j)
        l=j;d=s
      }
      fan(inside,u);fan(out,v)
    }
    return [inside,out]
  }
  for(const rule of rules){
    let region=current,other=[]
    const edge=rule.nose?[]:null
    for(const test of rule.planes){
      const [patch,rest]=partition(region,test,test===rule.planes[0]?edge:null)
      region=patch
      for(const id of rest)other.push(id)
      if(!region.length)break
    }
    current=other
    if(!region.length)continue
    function emit(ids,side){
      if(!ids.length)return
      const key=rule.key+(side>0?'-R':side<0?'-L':'')
      const face=edge?.length?tornFace(edge,key):null
      rows.push({rule,side,key,face,geometry:bake(ids)})
    }
    if(rule.joint){
      const {joint}=rule
      const split=(x,y,z)=>x+.017*Math.sin(19*y+7*z)+.036*(y-.5)
      const [r,rem]=partition(region,(x,y,z)=>split(x,y,z)-joint)
      const [l,mid]=partition(rem,(x,y,z)=>-split(x,y,z)-joint)
      emit(r,1);emit(l,-1);emit(mid,0)
    }else emit(region,0)
  }
  if(rows.length)bake(current.concat(protectedIds),g)
  return rows
}
