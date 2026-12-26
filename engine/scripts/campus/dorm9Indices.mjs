// SPDX-License-Identifier: MIT
// Offline only. Run from engine with node --import tsx scripts/campus/dorm9Indices.mjs
// to check the reviewed export. Pass --write to regenerate its index recipe.
import {strict as assert} from 'node:assert'
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {MeshoptSimplifier} from 'meshoptimizer/simplifier'
import {Box3,Triangle,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {registerModel,sourcePrimitive} from '../../src/view/modelSource.ts'

const asset='dorm9',sha256='d828ac8dcda1a907fc8958ce16bbab712ad0f613e6fbacba06f868b0a48b2912'
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')

async function parts(){
  const bytes=readFileSync('public/models/dorm9.glb.gz')
  assert.equal(hash(bytes),sha256,'Review the changed export before selecting its static groups')
  const b=gunzipSync(bytes)
  const glb=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'')
  registerModel(asset,glb,false)
  const rows=[]
  glb.scene.traverse(mesh=>{
    if(!mesh.isInstancedMesh)return
    const {nodeIndex:ni,primitive:pi}=sourcePrimitive(mesh)
    // Seven condenser housings / grilles, eighteen balcony laundry groups.
    const ac=ni>=68&&ni<=71
    if(ac?pi>+(ni<71):pi!==0||ni<217||ni>236||ni===230||ni===234)return
    const node=glb.parser.json.nodes[ni],g=mesh.geometry
    assert(!node.extensions.EXT_mesh_gpu_instancing.attributes.SCALE&&!node.scale&&!node.matrix&&!node.extras.siteBands)
    assert.equal(node.extras.siteZone,ac?'structure':'plant')
    const {position,normal,color}=g.attributes,vertices=position.count
    const values=a=>Float32Array.from({length:vertices*a.itemSize},(_,i)=>a.getComponent(Math.floor(i/a.itemSize),i%a.itemSize))
    const index=Uint32Array.from(g.index.array),points=values(position),normals=values(normal),colors=values(color)
    const attrs=new Float32Array(vertices*6)
    assert(color.itemSize===4&&vertices<=65535&&index.length<65535)
    for(let i=0;i<vertices;i++)for(let j=0;j<3;j++){
      attrs[6*i+j]=normals[3*i+j]
      attrs[6*i+j+3]=colors[4*i+j]
    }
    rows.push({ni,pi,num:mesh.count,faces:index.length/3,vertices,ac,index,points,attrs,normals,colors})
  })
  assert.equal(rows.length,25)
  return rows.sort((a,b)=>a.ni-b.ni||a.pi-b.pi)
}

// Keep disconnected wires, plates, fabric, doors and hardware independent.

function pieces(r){
 const {index,points,vertices}=r
 const canonical=new Map(),parents=Uint32Array.from({length:vertices},(_,i)=>i)
 function find(i){return i===parents[i]?i:parents[i]=find(parents[i])}
 for(let i=0;i<vertices;i++){
   const key=points.subarray(i*3,i*3+3).join(',')
   if(canonical.has(key))parents[i]=canonical.get(key)
   else canonical.set(key,i)
 }
 for(let i=0;i<index.length;i+=3){
   const a=index[i],b=index[i+1],c=index[i+2]
   parents[find(a)]=find(b);parents[find(b)]=find(c)
 }
 const groups=new Map()
 for(let i=0;i<index.length;i+=3){
   const k=find(index[i])
   if(!groups.has(k))groups.set(k,[])
   groups.get(k).push(index[i],index[i+1],index[i+2])
 }
 return Array.from(groups.values(),ids=>({...r,index:Uint32Array.from(ids),faces:ids.length/3}))
}

// Retain the entire profile of an extruded wire. Remove axial rings only
// if all points can move along the extrusion together.
function grid(index,start,end,columns){
  const rows=[]
  for(let i=start;i<end;i+=6*columns){
    const a=[],d=[]
    for(let j=0;j<columns;j++){
      const k=i+j*6,next=i+((j+1)%columns)*6
      if(index[k]!==index[k+3]||index[k+2]!==index[k+4]||index[k+1]!==index[next]||index[k+2]!==index[next+5])return
      a.push(index[k]);d.push(index[k+5])
    }
    if(rows.length&&a.some((v,i)=>v!==rows.at(-1)[i]))return
    if(!rows.length)rows.push(a)
    rows.push(d)
  }
  return rows
}
function draw(rows,samples,cols,index,cap){
  const out=Array.from(index.subarray(0,cap))
  for(let i=1;i<samples.length;i++){
    const a=rows[samples[i-1]],b=rows[samples[i]]
    for(let j=0;j<cols.length;j++){
      const u=cols[j],v=cols[(j+1)%cols.length]
      out.push(a[u],a[v],b[v],a[u],b[v],b[u])
    }
  }
  out.push(...index.subarray(index.length-cap))
  return Uint32Array.from(out)
}
const range=n=>Array.from({length:n},(_,j)=>j)
function strips(r){
 const {index,faces,points}=r

 // Recognise complete four-band annuli or capped tubular extrusions by
 // checking every source quad, including wraparound and shared rings.
 const ring=r.ac&&faces%8===0&&faces/8>=20&&faces/8<=36
 const columns=ring?faces/8:[5,6,8].find(n=>faces>2*(n-2)&&(faces-2*(n-2))%(2*n)===0&&
   grid(index,3*(n-2),index.length-3*(n-2),n))
 if(!columns)return []
 const cap=ring?0:(columns-2)*3
 const rows=grid(index,cap,index.length-cap,columns)
 if(!rows)return []
 const out=[]
 if(ring){
   for(const stride of [3,2]){
     const count=columns/stride
     if(!Number.isInteger(count)||count<10)continue
     const columnsKept=range(count).map(i=>Math.floor(i*columns/count))
     out.push(draw(rows,range(rows.length),columnsKept,index,cap))
   }
   return out
 }
 const centers=rows.map(ids=>ids.reduce((q,v)=>q.add(new Vector3().fromArray(points,3*v)),new Vector3()).multiplyScalar(1/columns))
 const positions=Array.from({length:r.vertices},(_,i)=>new Vector3().fromArray(points,3*i))
 const dir=new Vector3(),p=new Vector3()
 const seen=new Set()
 for(const bound of [.004,.0027,.0015,.00075]){
   const keep=[0]
   function walk(i,j){
     let worst=bound*bound,k=-1
     dir.subVectors(centers[j],centers[i])
     const length=dir.lengthSq()
     for(let m=i+1;m<j;m++){
       const t=length>1e-10?Math.max(0,Math.min(1,p.subVectors(centers[m],centers[i]).dot(dir)/length)):0
       for(let s=0;s<columns;s++){
         const error=p.lerpVectors(positions[rows[i][s]],positions[rows[j][s]],t).distanceToSquared(positions[rows[m][s]])
         if(error>worst){worst=error;k=m}
       }
     }
     if(k>=0){walk(i,k);walk(k,j)}
     else keep.push(j)
   }
   walk(0,rows.length-1)
   if(keep.length===rows.length||seen.has(keep.join()))continue
   seen.add(keep.join())
   out.push(draw(rows,keep,range(columns),index,cap))
 }
 return out
}

// Distances use the original packed colours to prevent matching an adjacent material.

function tree(faces){
  const box=new Box3()
  for(const t of faces)box.expandByPoint(t.a).expandByPoint(t.b).expandByPoint(t.c)
  if(faces.length<=12)return {box,faces}
  const {x,y,z}=box.getSize(new Vector3()),k=x>=y&&x>=z?'x':y>=z?'y':'z'
  faces.sort((a,b)=>a.a[k]+a.b[k]+a.c[k]-b.a[k]-b.b[k]-b.c[k])
  const mid=faces.length>>1
  return {box,l:tree(faces.slice(0,mid)),r:tree(faces.slice(mid))}
}
function bound(box,p){
  const x=Math.max(0,box.min.x-p.x,p.x-box.max.x)
  const y=Math.max(0,box.min.y-p.y,p.y-box.max.y)
  const z=Math.max(0,box.min.z-p.z,p.z-box.max.z)
  return x*x+y*y+z*z
}

// Accept a candidate only if each source patch has all three vertices
// within 5 mm of the SAME target triangle of matching colour. Convexity
// then bounds the entire patch. Split ambiguous patches on the longest
// edge. Check both directions to exclude gaps and invented bridges.
function covered(from,to){
  const limit=(.005-1e-8)**2,hit=new Vector3()
  const mids=range(21).map(()=>new Vector3())
  let visits=0
  function fits(tree,a,b,c,epsilon){
    if(bound(tree.box,a)>epsilon||bound(tree.box,b)>epsilon||bound(tree.box,c)>epsilon)return false
    if(!tree.faces)return fits(tree.l,a,b,c,epsilon)||fits(tree.r,a,b,c,epsilon)
    for(const q of tree.faces){
      if(q.closestPointToPoint(a,hit).distanceToSquared(a)<=epsilon&&
        q.closestPointToPoint(b,hit).distanceToSquared(b)<=epsilon&&
        q.closestPointToPoint(c,hit).distanceToSquared(c)<=epsilon)return true
    }
    return false
  }
  function patch(tree,a,b,c,depth){
    if(++visits>300000)return false
    if(fits(tree,a,b,c,limit))return true
    if(depth>=mids.length)return false
    const x=a.distanceToSquared(b),y=b.distanceToSquared(c),z=c.distanceToSquared(a)
    if(y>x&&y>=z)[a,b,c]=[b,c,a]
    else if(z>x&&z>y)[a,b,c]=[c,a,b]
    const m=mids[depth].lerpVectors(a,b,.5)
    return patch(tree,a,m,c,depth+1)&&patch(tree,m,b,c,depth+1)
  }
  const p=new Vector3()
  for(const [ink,group] of from.colors){
    const tree=to.colors.get(ink)?.tree
    if(!tree)return false
    for(const t of group.list){
      const {a,b,c}=t
      // Keep an extra margin at regular samples and triangle centroids.
      for(let i=0;i<=4;i++)for(let j=0;j<=4-i;j++){
        p.copy(a).multiplyScalar(1-(i+j)/4).addScaledVector(b,i/4).addScaledVector(c,j/4)
        if(!fits(tree,p,p,p,.00445**2))return false
      }
      t.getMidpoint(p)
      if(!fits(tree,p,p,p,.00445**2)||!patch(tree,a,b,c,0))return false
    }
  }
  return true
}

function shape(row,ids,original){
  const colors=new Map(),vertices=range(row.vertices).map(i=>new Vector3().fromArray(row.points,i*3))
  const normals=vertices.map((_,i)=>new Vector3().fromArray(row.normals,3*i))
  const normal=new Vector3(),flat=new Vector3()
  const rgb=i=>row.colors.subarray(4*i,4*i+4).join()
  let area=0
  for(let i=0;i<ids.length;i+=3){
    const a=ids[i],b=ids[i+1],c=ids[i+2],ink=rgb(a)
    if(ink!==rgb(b)||ink!==rgb(c))return
    const t=new Triangle(vertices[a],vertices[b],vertices[c]),value=t.getArea()
    if(value<1e-13)return
    normal.copy(normals[a]).add(normals[b]).add(normals[c])
    if(t.getNormal(flat).dot(normal)<-1e-7&&!original.has(a+':'+b+':'+c))return
    const group=colors.get(ink)??{list:[],area:0}
    area+=value
    group.area+=value
    group.list.push(t)
    colors.set(ink,group)
  }
  for(const g of colors.values())g.tree=tree(g.list)
  return {colors,area}
}

function compact(row){
  const names=Array.from(new Set(row.index)),ids=new Map(names.map((n,i)=>[n,i]))
  const map=(p,size)=>Float32Array.from({length:names.length*size},(_,k)=>p[names[Math.floor(k/size)]*size+k%size])
  return {...row,names,index:Uint32Array.from(row.index,n=>ids.get(n)),points:map(row.points,3),normals:map(row.normals,3),
    colors:map(row.colors,4),attrs:map(row.attrs,6),vertices:names.length}
}
function constraints(row){
  const extremes=new Uint8Array(row.vertices),triangles=new Set()
  const p=row.points
  for(let i=0;i<row.index.length;i+=3){
    const [a,b,c]=row.index.subarray(i,i+3)
    triangles.add(a+':'+b+':'+c)
  }
  for(let axis=0;axis<3;axis++){
    let lo=0,hi=0
    for(let i=1;i<row.vertices;i++){
      if(p[3*i+axis]<p[3*lo+axis])lo=i
      if(p[3*i+axis]>p[3*hi+axis])hi=i
    }
    extremes[lo]=extremes[hi]=1
  }

  return {extremes,triangles}
}

function reducePiece(row){
  if(row.faces<=16)return row.index
  const r=compact(row)
  const {extremes,triangles}=constraints(r)
  const source=shape(r,r.index,triangles)
  if(!source)return row.index
  const choices=strips(r).map(ids=>({ids,weight:1}))
  // Preserve creases, colour changes, open borders and axial extremes.
  // The simplifier's reported error is only a search hint.
  for(const [limit,weight,anchor] of [[5,.007,0],[5,.02,1],[5,.06,1],[5,.15,1],[4,.02,1],[3,.02,1],[2,.02,1],[1,.02,1],[.6,.02,1]]){
    const [ids]=MeshoptSimplifier.simplifyWithAttributes(r.index,r.points,3,r.attrs,6,
      [weight,weight,weight,.12,.12,.12],anchor?extremes:null,Math.max(24,Math.floor(r.faces*.05)*3),
      limit*.001,['ErrorAbsolute','LockBorder'])
    if(ids.length&&ids.length<r.index.length)choices.push({ids,weight})
  }
  for(const {ids} of choices.sort((a,b)=>a.ids.length-b.ids.length||b.weight-a.weight)){
    const next=shape(r,ids,triangles)
    if(!next||Math.abs(next.area/source.area-1)>.025||pieces({...r,index:ids}).length!==1)continue
    if([...source.colors].some(([key,g])=>Math.abs((next.colors.get(key)?.area??0)/g.area-1)>.035))continue
    if(covered(source,next)&&covered(next,source))return ids.map(i=>r.names[i])
  }
  return row.index
}

// Encode unchanged triangle runs directly. Other faces use corners of the source index array.

function corners(row){
  const {index,vertices,ids}=row
  const map=new Map(),first=new Int32Array(vertices).fill(-1)
  for(let k=0;k<index.length;k++)if(first[index[k]]<0)first[index[k]]=k
  assert(index.length<65535)
  for(let k=0;k<index.length;k+=3){
    const key=index.subarray(k,k+3).join()
    assert(!map.has(key),'Duplicate original triangle')
    map.set(key,k/3)
  }
  let at=-1,n=0
  const out=[]
  function flush(){if(n)out.push(65535,at,n);n=0}
  for(let k=0;k<ids.length;k+=3){
    const tri=ids.subarray(k,k+3),face=map.get(tri.join())
    if(face===undefined){
      flush()
      for(const v of tri){assert(first[v]>=0);out.push(first[v])}
    }else{
      if(n&&at+n!==face)flush()
      if(!n)at=face
      n++
    }
  }
  flush()
  return out
}

// Rows: GLB node, primitive, instance count, vertices, source faces,
// offset and length in 16-bit words, resulting faces.
await MeshoptSimplifier.ready
const groups=[],words=[],seen=new Map()
let main=0,shadow=0
for(const row of await parts()){
  const ids=Uint16Array.from(pieces(row).flatMap(piece=>Array.from(reducePiece(piece))))
  const payload=corners({...row,ids}),key=payload.join()
  if(!seen.has(key)){seen.set(key,words.length);words.push(...payload)}
  const faces=ids.length/3,saved=(row.faces-faces)*row.num
  assert(saved>0)
  main+=saved
  if(row.ac)shadow+=saved
  groups.push([row.ni,row.pi,row.num,row.vertices,row.faces,seen.get(key),payload.length,faces])
}
const buffer=Buffer.alloc(words.length*2)
words.forEach((v,i)=>buffer.writeUInt16LE(v,i*2))
const corners64=buffer.toString('base64')
const checksum=hash(JSON.stringify([asset,sha256,groups,corners64]))
const result=JSON.stringify({asset,sha256,groups,corners:corners64,checksum},null,2)+'\n'
const file='src/adapters/dorm9Indices.json'
console.log({groups:groups.length,main,shadow,bytes:result.length,checksum})
if(process.argv.includes('--write'))writeFileSync(file,result)
else assert(readFileSync(file,'utf8')===result,'Index recipe differs from the reviewed output')
