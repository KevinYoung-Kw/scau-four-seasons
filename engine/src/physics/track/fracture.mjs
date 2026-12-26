// SPDX-License-Identifier: MIT
// Solid breakable accessories. Cut actual faces against a 3-D Voronoi
// partition of this particular part. Keep UVs, paint and the true curved
// outside. A sloping windscreen or a sculpted lamp is not a flat decal.
import * as T from 'three'
import {crackEdges} from './laminate.mjs'
import {cloud} from './envelope.mjs'
const {min,max,sqrt,abs}=Math
const gap=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2
const dot=(p,n)=>p[0]*n[0]+p[1]*n[1]+p[2]*n[2]
const lerp=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t)
function normal(a,b,c){
  const u=b[0]-a[0],v=b[1]-a[1],w=b[2]-a[2]
  const x=c[0]-a[0],y=c[1]-a[1],z=c[2]-a[2]
  return [v*z-w*y,w*x-u*z,u*y-v*x]
}
function area(a,b,c){
  const n=normal(a,b,c)
  return .5*sqrt(dot(n,n))
}
function inventory(meshes,filter){
  let sum=0
  const triangles=[]
  for(const [id,m] of meshes.entries()){
    if(filter&&!filter(m))continue
    const g=m.geometry,ix=g.index.array
    const {position:p,normal:n,uv,color}=g.attributes
    const verts=[]
    for(let j=0;j<p.count;j++)verts.push([
      p.getX(j),p.getY(j),p.getZ(j),n.getX(j),n.getY(j),n.getZ(j),
      uv?.getX(j)??0,uv?.getY(j)??0,color?.getX(j)??1,color?.getY(j)??1,color?.getZ(j)??1])
    for(let j=0;j<ix.length;j+=3){
      const a=verts[ix[j]],b=verts[ix[j+1]],c=verts[ix[j+2]]
      const s=area(a,b,c)
      if(s<1e-11)continue
      sum+=s
      triangles.push({id,a,b,c,sum})
    }
  }
  return {triangles,sum}
}
// Sample by surface area, not vertex density. A low-poly pane may be
// only two triangles while the lamp behind it is thousands of faces.
function sites(sheet,count,name){
  let state=85167
  for(const ch of name)state=(Math.imul(state,31)+ch.charCodeAt(0))|0
  const rand=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296)
  const {triangles,sum}=sheet
  const cells=[]
  for(let i=0;i<count;i++){
    let best=-1,pick
    for(let k=0;k<5;k++){
      const value=sum*rand()
      let lo=0,hi=triangles.length-1
      while(lo<hi){
        const m=(lo+hi)>>1
        if(triangles[m].sum<value)lo=m+1
        else hi=m
      }
      const {a,b,c}=triangles[lo],t=sqrt(rand()),u=rand()
      const q=[0,1,2].map(j=>a[j]*(1-t)+t*(b[j]*(1-u)+u*c[j]))
      let d=Infinity
      for(const {seed} of cells)d=min(d,gap(q,seed))
      if(d>best){best=d;pick=q}
    }
    if(best<.000012)break
    cells.push({seed:pick,faces:[],area:0,edges:[]})
  }
  for(const cell of cells){
    const q=cell.seed
    for(const {seed:p} of cells){
      if(p===q)continue
      const n=p.map((x,i)=>x-q[i])
      cell.edges.push({n,d:.5*(dot(p,p)-dot(q,q)),r:dot(n,n)})
    }
    cell.edges.sort((a,b)=>a.r-b.r)
  }
  return cells
}

function cut({triangles},cells){
  for(const {id,a,b,c} of triangles){
    // A convex cell containing all three corners also contains the face.
    let i=0,j=0,k=0,x=Infinity,y=Infinity,z=Infinity
    for(let t=0;t<cells.length;t++){
      const q=cells[t].seed,u=gap(a,q),v=gap(b,q),w=gap(c,q)
      if(u<x){x=u;i=t}
      if(v<y){y=v;j=t}
      if(w<z){z=w;k=t}
    }
    if(i===j&&j===k){
      cells[i].faces.push({id,a,b,c})
      cells[i].area+=area(a,b,c)
      continue
    }
    for(const cell of cells){
      let polygon=[a,b,c]
      for(const {n,d} of cell.edges){
        let last=polygon.at(-1),dl=dot(last,n)-d
        let inside=0
        for(const q of polygon)if(dot(q,n)<=d)inside++
        if(!inside){polygon=[];break}
        if(inside===polygon.length)continue
        const next=[]
        for(const q of polygon){
          const v=dot(q,n)-d
          if((v>0)!==(dl>0))next.push(lerp(last,q,dl/(dl-v)))
          if(v<=0)next.push(q)
          last=q;dl=v
        }
        polygon=next
      }
      for(let t=2;t<polygon.length;t++){
        const a=polygon[0],b=polygon[t-1],c=polygon[t],s=area(a,b,c)
        if(s<1e-12)continue
        cell.faces.push({id,a,b,c})
        cell.area+=s
      }
    }
  }
}

// Build one small support polytope per cell from measured extrema.
// The drawing is batched separately, the moving bodies do not share poses.
function support(vertices,area,total){
  const low=[Infinity,Infinity,Infinity],high=low.map(x=>-x)
  for(const p of vertices)for(let i=0;i<3;i++){
    low[i]=min(low[i],p[i]);high[i]=max(high[i],p[i])
  }
  const center=low.map((v,i)=>(v+high[i])*.5)
  const points=new Set()
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++){
    if(!i&&!j&&!k)continue
    let best=-Infinity,extreme
    for(const p of vertices){
      const d=p[0]*i+p[1]*j+p[2]*k
      if(d>best){best=d;extreme=p}
    }
    points.add(extreme)
  }
  return {center,cloud:cloud(vertices,center),size:high.map((v,i)=>v-low[i]),fraction:area/total,
    points:Array.from(points,p=>[p[0]-center[0],p[1]-center[1],p[2]-center[2]])}
}
const pointId=p=>Math.round(p[0]*1e5)+','+Math.round(p[1]*1e5)+','+Math.round(p[2]*1e5)
function edge(map,a,b){
  const x=pointId(a),y=pointId(b)
  if(x===y)return
  const key=x<y?x+'/'+y:y+'/'+x
  if(map.has(key))map.delete(key)
  else map.set(key,[a,b])
}
// The cut sites are visual cells. A cut is not a pre-broken part.
// Measure the common edge across UV/material seams once, in local metres.
function sharedEdges(owners,joins,id,edges){
  for(const [key,[a,b]] of edges){
    if(!owners.has(key)){owners.set(key,id);continue}
    const other=owners.get(key)
    if(other===id)continue
    const d=Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])
    const key2=other+':'+id
    if(!joins.has(key2))joins.set(key2,{a:other,b:id,span:0,point:[0,0,0]})
    const e=joins.get(key2)
    e.span+=d
    for(let j=0;j<3;j++)e.point[j]+=(a[j]+b[j])*.5*d
  }
}

function inside(a,h){
  const t=h/max(.00001,Math.hypot(a[3],a[4],a[5]))
  const p=a.slice()
  for(let j=0;j<3;j++){p[j]-=p[j+3]*t;p[j+3]*=-1}
  return p
}
function bevel(batch,a,b,c){
  const n=normal(a,b,c)
  const t=1/max(1e-10,sqrt(dot(n,n)))
  for(const p of [a,b,c])batch.push([p[0],p[1],p[2],n[0]*t,n[1]*t,n[2]*t,0,0,1,1,1])
}

// A cell has one rigid transform. Share identical corners within that
// cell and material only. The spatial hash selects candidates, never a
// weld tolerance. Sharp bevel normals, UV seams, colours and the original
// triangle order must survive even when two fragments still touch.
function appendCell(batch,vertices,center){
  const {verts,index}=batch
  const size=1<<Math.ceil(Math.log2(2*vertices.length))
  const slots=index&&new Uint32Array(size)
  for(const p of vertices){
    const x=p[0]-center[0],y=p[1]-center[1],z=p[2]-center[2]
    if(slots){
      const key=Math.imul(x*1e6,73856093)^Math.imul(y*1e6,19349663)^Math.imul(z*1e6,83492791)
      let k=key&(size-1)
      while(slots[k]){
        const v=verts[slots[k]-1]
        if(Object.is(x,v[0])&&Object.is(y,v[1])&&Object.is(z,v[2])){
          let i=3
          while(i<p.length&&Object.is(v[i],p[i]))i++
          if(i===p.length)break
        }
        k=(k+1)&(size-1)
      }
      if(slots[k]){index.push(slots[k]-1);continue}
      slots[k]=verts.length+1
      index.push(verts.length)
    }
    const v=p.slice()
    v[0]=x;v[1]=y;v[2]=z
    verts.push(v)
  }
}

// Each released assembly already uses one bone per rigid cell. Opaque
// untextured finishes can share that palette and one depth draw. Keep
// the original triangle order within a finish. Transparent optics must
// still sort independently and textured materials keep their own shader.
function packFinishes(batches,mats){
  const groups=new Map()
  for(let i=0;i<batches.length;i++){
    const m=mats[i],batch=batches[i]
    if(!batch.verts.length||!m.isMeshStandardMaterial||m.isMeshPhysicalMaterial||
       m.transparent||m.opacity!==1||m.alphaTest||m.side!==T.DoubleSide||
       m.emissive.r||m.emissive.g||m.emissive.b||m.flatShading||
       m.onBeforeCompile!==T.Material.prototype.onBeforeCompile||
       Object.values(m).some(v=>v?.isTexture))continue
    const k=m.envMapIntensity
    if(!groups.has(k))groups.set(k,[])
    groups.get(k).push(i)
  }
  for(const ids of groups.values()){
    if(ids.length<2)continue
    const all={verts:[],runs:[],index:[]}
    let size=0
    for(const i of ids)size+=batches[i].verts.length
    const finish=all.finish=new Float32Array(2*size)
    for(const i of ids){
      const {verts,runs,index}=batches[i],m=mats[i]
      const offset=all.verts.length
      for(const n of index)all.index.push(n+offset)
      for(const {start,end,id} of runs)all.runs.push({start:start+3*offset,end:end+3*offset,id})
      for(const p of verts){
        const j=all.verts.length*2
        finish[j]=m.roughness;finish[j+1]=m.metalness
        p[8]=m.color.r*(m.vertexColors?p[8]:1)
        p[9]=m.color.g*(m.vertexColors?p[9]:1)
        p[10]=m.color.b*(m.vertexColors?p[10]:1)
        all.verts.push(p)
      }
      batches[i].verts=[]
    }
    batches[ids[0]]=all
  }
}
function finishes(base){
  const m=base.clone()
  m.vertexColors=true
  m.color.set(0xffffff)
  m.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec2 finish; flat out vec2 coating;\n'+shader.vertexShader
      .replace('#include <color_vertex>','#include <color_vertex>\ncoating=finish;')
    shader.fragmentShader='flat in vec2 coating;\n'+shader.fragmentShader
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=coating.x;')
      .replace('#include <metalnessmap_fragment>','float metalnessFactor=coating.y;')
  }
  return m
}

function buffers({verts,runs,index,finish},gpu){
  if(!verts.length)return null
  const g=new T.BufferGeometry()
  for(const [name,offset,n] of [['position',0,3],['normal',3,3],['uv',6,2],['color',8,3]]){
    const a=new T.BufferAttribute(new Float32Array(verts.length*n),n)
    for(let j=0;j<verts.length;j++)for(let k=0;k<n;k++)a.array[n*j+k]=verts[j][offset+k]
    g.setAttribute(name,a)
  }
  if(gpu){
    if(finish)g.setAttribute('finish',new T.BufferAttribute(finish,2))
    g.setIndex(index)
    const ids=new Uint16Array(verts.length*4),weights=new Uint8Array(ids.length)
    for(const {id,start,end} of runs)for(let k=start/3;k<end/3;k++){
      ids[4*k]=id;weights[4*k]=255
    }
    g.setAttribute('skinIndex',new T.BufferAttribute(ids,4))
    g.setAttribute('skinWeight',new T.BufferAttribute(weights,4,true))
  }
  return {geometry:g,runs}
}

// Every vertex in buffers() belongs to one rigid cell with weight 1.
// Read its one transform in both passes instead of fetching three more
// matrices whose weights are exactly zero. Keep the original bind frames.
const rigidMaterials=new WeakSet()
function rigidPalette(material){
  if(rigidMaterials.has(material))return
  rigidMaterials.add(material)
  const key=material.customProgramCacheKey(),compile=material.onBeforeCompile
  material.customProgramCacheKey=()=>key+'-rigid-cell'
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer)
    shader.vertexShader=shader.vertexShader
      .replace('#include <skinbase_vertex>','mat4 cellTransform = getBoneMatrix(skinIndex.x);')
      .replace('#include <skinnormal_vertex>',`
        mat4 cellNormal = bindMatrixInverse * cellTransform * bindMatrix;
        objectNormal = (cellNormal * vec4(objectNormal, 0.0)).xyz;
        #ifdef USE_TANGENT
          objectTangent = (cellNormal * vec4(objectTangent, 0.0)).xyz;
        #endif`)
      .replace('#include <skinning_vertex>',`
        vec4 cellVertex = bindMatrix * vec4(transformed, 1.0);
        transformed = (bindMatrixInverse * (cellTransform * cellVertex)).xyz;`)
  }
}

// Collapse all cells with the same source material to a single draw.
// Keep positions local until drawing, so frame rate and camera cannot
// change the fracture paths or the piece trajectories on replay.
function bake(group,batches,materials,cells,gpu){
  // One rigid transform per cell. The colour and shadow passes read the
  // same palette. Leave the original CPU stream for offline geometry QA.
  const bones=gpu?cells.map(()=>new T.Bone()):null
  const skeleton=gpu?new T.Skeleton(bones):null
  let depth
  const rows=[]
  group.clear()
  for(let i=0;i<batches.length;i++){
    const batch=batches[i]
    if(!batch)continue
    const {runs,geometry:g}=batch
    const {position,normal}=g.attributes
    let m
    if(skeleton){
      m=new T.SkinnedMesh(g,g.attributes.finish?finishes(materials[i]):materials[i])
      m.bind(skeleton,new T.Matrix4())
      rigidPalette(m.material)
      if(!m.material.transparent){
        depth??=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})
        rigidPalette(depth)
        m.customDepthMaterial=depth
      }
      // Skinning is in world coordinates. Avoid resampling thousands
      // of skinned vertices for the sort centre on first visibility.
      m.boundingSphere=new T.Sphere()
      if(m.material.transparent)rows.push({mesh:m,runs,raw:position.array})
    }else{
      position.setUsage(T.DynamicDrawUsage);normal.setUsage(T.DynamicDrawUsage)
      m=new T.Mesh(g,materials[i])
    }
    m.castShadow=!m.material.transparent;m.receiveShadow=true
    m.frustumCulled=false
    group.add(m)
    if(!skeleton)rows.push({position,normal,raw:position.array.slice(),norm:normal.array.slice(),runs})
  }
  if(skeleton)return bodies=>{
    for(let i=0;i<bones.length;i++){
      const {x,y,z,r}=bodies[i]
      bones[i].matrixWorld.set(r[0],r[1],r[2],x,r[3],r[4],r[5],y,r[6],r[7],r[8],z,0,0,0,1)
    }
    // Three sorts transparent meshes by their first visible bounds. A
    // single shard's centre puts a lens on the wrong side of a translucent
    // test barrier. Match the original float32 upload for the sort key once.
    for(const {mesh,runs,raw} of rows){
      const box=new T.Box3(),point=new T.Vector3()
      for(const {id,start,end} of runs){
        const {x,y,z,r}=bodies[id]
        for(let k=start;k<end;k+=3){
          const a=raw[k],b=raw[k+1],c=raw[k+2]
          point.set(Math.fround(r[0]*a+r[1]*b+r[2]*c+x),
            Math.fround(r[3]*a+r[4]*b+r[5]*c+y),
            Math.fround(r[6]*a+r[7]*b+r[8]*c+z))
          box.expandByPoint(point)
        }
      }
      box.getCenter(mesh.boundingSphere.center)
    }
    rows.length=0
  }
  return bodies=>{
    for(const {position,normal,raw,norm,runs} of rows){
      const p=position.array,n=normal.array
      for(const {id,start,end} of runs){
        const {x,y,z,r}=bodies[id]
        for(let k=start;k<end;k+=3){
          const a=raw[k],b=raw[k+1],c=raw[k+2],u=norm[k],v=norm[k+1],w=norm[k+2]
          for(let j=0;j<3;j++){
            const i=3*j
            p[k+j]=r[i]*a+r[i+1]*b+r[i+2]*c+(j===0?x:j===1?y:z)
            n[k+j]=r[i]*u+r[i+1]*v+r[i+2]*w
          }
        }
      }
      position.needsUpdate=normal.needsUpdate=true
    }
  }
}

export function cutPart(group,spec,gpu=false,cache){
  const kind=spec.material,span=max(...spec.size)
  const laminated=kind==='laminate',pane=laminated||kind==='glass'
  const lamp=kind==='lens'||kind==='lamp'
  const clear=pane||lamp
  const count=laminated?67:kind==='glass'?min(44,Math.ceil(29*span)):
    lamp?min(16,3+Math.ceil(span*11)):
    kind==='carbon'?4:kind==='trim'?min(18,3+Math.ceil(span*11)):0
  if(count<2)return
  const mats=group.children.map(m=>m.material)
  const h=laminated?.0046:pane?.0036:kind==='carbon'?.0015:.0024
  const rim=mats.length
  mats.push(new T.MeshStandardMaterial({color:lamp?0x687577:clear?0x9ab9bf:0x22282c,
    roughness:clear?.26:.6,metalness:clear?.23:.11,side:T.DoubleSide}))
  // The shared buffers hold only material coordinates and skin indices.
  // Each instance binds a new skeleton, transparent sort bounds and poses.
  if(cache?.buffers)return bake(group,cache.buffers,mats,spec.cells,true)
  const sheet=inventory(group.children,lamp?m=>m.userData.lens:null)
  if(!sheet.sum)return
  const partition=sites(sheet,count,spec.key)
  cut(sheet,partition)
  const cells=partition.filter(q=>q.area>0)
  if(cells.length<2)return
  // Whole rigid optical barrels stay intact even after the carrier tears.
  // Match the surface layers once so replay never repartitions the asset.
  let opticMass=0
  if(lamp){
    for(let n=1;n<=5;n++){
      const unit=inventory(group.children,m=>m.userData.optic===n)
      if(!unit.sum)continue
      const fraction=n===5?.094:.056
      if(n===5&&span>.23){
        // A long light guide can fracture along the housing. The four
        // individual projector barrels retain their original meshes.
        const sections=sites(unit,min(5,Math.ceil(span/.136)),spec.key+'-guide')
        cut(unit,sections)
        for(const q of sections)if(q.area>0){
          cells.push({...q,optic:n,fraction:fraction*q.area/unit.sum})
        }
      }else cells.push({faces:unit.triangles,area:unit.sum,optic:n,fraction})
      opticMass+=fraction
    }
    const base=inventory(group.children,m=>!m.userData.lens&&!m.userData.optic)
    if(base.sum){
      // A carrier can split around its separate mounting ears, but
      // remains a single bolted object until a local ligament fails.
      const shell=sites(base,min(5,1+Math.floor(span/.104)),spec.key+'-carrier')
      cut(base,shell)
      for(const q of shell)if(q.area>0)cells.push({...q,housing:true,fraction:q.area/base.sum})
    }
  }
  const shieldMass=cells.at(-1).housing?.19:1-opticMass

  const batches=mats.map(()=>({verts:[],runs:[],index:gpu?[]:null}))
  const owners=new Map(),joins=new Map()
  const hard=kind==='carbon'||kind==='trim'
  spec.cells=[]
  for(const [id,cell] of cells.entries()){
    const faces=mats.map(()=>[]),edges=new Map()
    for(const {id:mat,a,b,c} of cell.faces){
      faces[mat].push(a,b,c)
      if(kind==='carbon'&&spec.nose)faces[rim].push(inside(a,h),inside(c,h),inside(b,h))
      edge(edges,a,b);edge(edges,b,c);edge(edges,c,a)
      if(pane&&!laminated||lamp&&!cell.housing&&!cell.optic)faces[mat].push(inside(a,h),inside(c,h),inside(b,h))
    }
    if(hard)sharedEdges(owners,joins,id,edges)
    if(!laminated&&(!cell.optic||cell.optic===5))for(const [a,b] of edges.values()){
      const u=inside(a,h),v=inside(b,h)
      bevel(faces[rim],a,b,v)
      bevel(faces[rim],a,v,u)
    }
    const state=support(faces.flat(),cell.area,sheet.sum)
    if(lamp){
      if(cell.housing){state.housing=true;state.fraction=(1-shieldMass-opticMass)*cell.fraction}
      else if(cell.optic){state.optic=cell.optic;state.fraction=cell.fraction}
      else state.fraction*=shieldMass
    }
    spec.cells.push(state)
    for(const [m,vertices] of faces.entries()){
      if(!vertices.length)continue
      // Materials may be shared by rigid optics. Their cells retain
      // independent bone indices, centres and crack boundaries.
      const batch=batches[gpu&&!mats[m].transparent?mats.indexOf(mats[m]):m]
      const {verts,runs}=batch,start=3*verts.length
      appendCell(batch,vertices,state.center)
      runs.push({start,end:3*verts.length,id})
    }
  }
  if(hard){
    spec.seams=Array.from(joins.values())
    for(const e of spec.seams)for(let j=0;j<3;j++)e.point[j]/=e.span
  }
  if(gpu)packFinishes(batches,mats)
  const geometry=batches.map(batch=>buffers(batch,gpu))
  if(cache&&gpu&&!laminated)cache.buffers=geometry
  const draw=bake(group,geometry,mats,cells,gpu)
  if(!laminated)return draw
  const crack=crackEdges(group,cells,spec)
  const display=(bodies,state)=>{draw(bodies);crack(bodies,state)}
  display.prepare=crack.prepare
  return display
}
