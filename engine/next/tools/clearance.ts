// SPDX-License-Identifier: MIT
// Bake verified gaps between rendered trim and signed contacts. The measured
// asset data retain their original credits, see content/campus/CREDITS.md.
// Run from engine/ with node --import tsx next/tools/clearance.ts
import {storeCeilings} from './store-ceilings'
import {venueParts} from './venue-parts'
import {overhangs} from './overhangs'
import {createHash} from 'node:crypto'
import {readFileSync, writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {strict as assert} from 'node:assert'

type V = [number,number,number]
type Box = [string,number,number,number,number,number,number,0]
type Surface = {models:Record<string,string>,viaduct:{rows:V[][]},pages:unknown[][]}
type GLB = {
  nodes:{mesh:number,extras:{sourceSpans:[number,number,string][]}}[]
  meshes:{primitives:{attributes:{POSITION:number},indices:number}[]}[]
  accessors:{componentType:number,count:number,type:string,bufferView:number,byteOffset?:number}[]
  bufferViews:{buffer:number,byteStride?:number,byteOffset?:number,byteLength:number}[]
}
const packPath='content/packs/campus.zijing.json',contactPath='public/campus/zijing.bin.gz'
const pack=JSON.parse(readFileSync(packPath,'utf8'))
const entity=pack.entities.find((e:{id:string})=>e.id==='district.zijing.span')
assert(entity?.view?.asset==='zijingspan'&&!entity.yaw&&!entity.scale&&!entity.rotation)
const origin:V=entity.p
const modelPath='public/'+pack.models[entity.view.asset]
const digest=(b:Buffer)=>createHash('sha256').update(b).digest('hex')
const model=readFileSync(modelPath), layer=readFileSync(contactPath), data=gunzipSync(layer)
const header:Surface=JSON.parse(data.subarray(4,4+data.readUInt32LE(0)).toString())
assert.equal(digest(model),header.models.zijingspan,'Layer and model do not match')
for(const tag of ['zijing-outer','zijing-frame','zijing-walk'])assert(header.pages.some(p=>p[2]===tag))
// sourceSpans address triangle ranges. A component can span more than
// one of the GLB's render batches. Weld exact positions within each tag.
class Group {
  points:V[]=[]
  private keys=new Map<string,number>()
  private roots:number[]=[]
  readonly triangles:number[][]=[]
  vertex(p:V){
    const key=p.join(','), prior=this.keys.get(key)
    if(prior!==undefined)return prior
    const id=this.points.length
    this.keys.set(key,id);this.points.push(p);this.roots.push(id)
    return id
  }
  root(i:number):number{return this.roots[i]===i?i:(this.roots[i]=this.root(this.roots[i]))}
  add(face:number[]){
    for(const j of face.slice(1))this.roots[this.root(j)]=this.root(face[0])
    this.triangles.push(face)
  }
  components(){
    const groups=new Map<number,number[][]>()
    for(const f of this.triangles){
      const k=this.root(f[0])
      if(!groups.has(k))groups.set(k,[])
      groups.get(k)!.push(f)
    }
    return [...groups.values()]
  }
}
const groups = new Map(['Balustrade.Cap','Balustrade.Post','Sign.Back','Sign.Blue','Trellis.Steel'].map(id=>[id,new Group()]))
function extract(model:Buffer,origin:V,select:(name:string)=>Group|undefined){
  const glb=gunzipSync(model)
  assert(glb.toString('ascii',0,4)==='glTF'&&glb.readUInt32LE(4)===2&&glb.readUInt32LE(8)===glb.length)
  const len=glb.readUInt32LE(12), doc:GLB=JSON.parse(glb.subarray(20,20+len).toString())
  assert(glb.toString('ascii',16,20)==='JSON'&&glb.toString('ascii',24+len,27+len)==='BIN')
  function field(i:number,indices=false){
    const a=doc.accessors[i],v=doc.bufferViews[a.bufferView]
    assert(!v.buffer&&(!v.byteStride||!indices&&v.byteStride===12))
    assert(indices?a.type==='SCALAR'&&[5123,5125].includes(a.componentType):a.type==='VEC3'&&a.componentType===5126)
    const type=a.componentType===5123?Uint16Array:a.componentType===5125?Uint32Array:Float32Array
    const n=(indices?1:3)*a.count, offset=a.byteOffset??0
    assert(offset+n*type.BYTES_PER_ELEMENT<=v.byteLength)
    return new type(glb.buffer as ArrayBuffer,glb.byteOffset+28+len+(v.byteOffset??0)+offset,n)
  }

  for(const node of doc.nodes){
    assert(Object.keys(node).every(k=>['name','mesh','extras'].includes(k)),'Unbaked node transform')
    const primitives=doc.meshes[node.mesh].primitives
    assert(primitives.length===1)
    const p=primitives[0], pos=field(p.attributes.POSITION),indices=field(p.indices,true)
    for(const [start,n,name] of node.extras.sourceSpans){
      const group=select(name)
      if(!group)continue
      assert(start>=0&&3*(start+n)<=indices.length)
      for(let j=start*3;j<3*(start+n);j+=3){
        group.add([j,j+1,j+2].map(k=>{
          const q=indices[k]*3
          assert(q+2<pos.length)
          return group.vertex([origin[0]+pos[q],origin[1]+pos[q+1],origin[2]+pos[q+2]])
        }))
      }
    }
  }
}
extract(model,origin,name=>groups.get(name))

// Accept only a closed, axis-aligned cuboid: two triangles on each of
// the six boundary planes, each triangle covering half that face.
// No enclosing boxes for skew members, lettering, vines, bolts or wires.
function cuboid(group:Group,faces:number[][]){
  const ids=[...new Set(faces.flat())]
  if(ids.length!==8||faces.length!==12)return
  const axes=[0,1,2].map(k=>[...new Set(ids.map(id=>group.points[id][k]))].sort((a,b)=>a-b))
  if(!axes.every(x=>x.length===2))return
  const sides=new Map<string,number[]>()
  for(const f of faces){
    if(new Set(f).size!==3)return
    const k=axes.findIndex((_,k)=>f.every(i=>group.points[i][k]===group.points[f[0]][k]))
    if(k<0)return
    const id=k+'/'+group.points[f[0]][k]
    sides.set(id,[...sides.get(id)??[],...f])
  }
  if(sides.size!==6)return
  for(const corners of sides.values()){
    if(corners.length!==6||new Set(corners).size!==4)return
    const diagonal=[...new Set(corners.filter((v,i)=>corners.indexOf(v)<i))]
    if(diagonal.length!==2||[0,1,2].filter(k=>group.points[diagonal[0]][k]!==group.points[diagonal[1]][k]).length!==2)return
  }
  const [x,y,z]=axes.map(([a,b])=>(a+b)/2),[w,h,d]=axes.map(([a,b])=>b-a)
  return {x,y,z,w,h,d}
}
type Solid=NonNullable<ReturnType<typeof cuboid>>
const all=(name:string)=>{
  const group=groups.get(name)!
  return group.components().map(f=>cuboid(group,f)).filter((c):c is Solid=>!!c)
}
// The signed contact layer defines walkway edges and elevations. Sample
// its actual profile, never infer a flat deck from the global GLB bounds.
function path(p:Solid) {
  const rows=header.viaduct.rows
  const i=rows.findIndex(row=>row[0][0]>=p.x)
  assert(i>0)
  const a=rows[i-1],b=rows[i],q=(p.x-a[0][0])/(b[0][0]-a[0][0])
  const sample=(k:number,m:number)=>a[k][m]+(b[k][m]-a[k][m])*q
  const north=p.z<sample(5,2),edge=north?0:a.length-1
  const dz=(north?1:-1)*(p.z-sample(edge,2))
  return {side:north?'north':'south',dz,above:p.y+p.h/2-sample(edge,1),low:p.y-p.h/2-sample(edge,1)}
}
const caps=all('Balustrade.Cap').filter(c=>path(c).above>1.2&&path(c).dz<c.d/2)
const posts=all('Balustrade.Post')
const boxes:Box[]=[]
const round=(x:number)=>Number(x.toFixed(6))
function push(tag:string,c:Solid){
  const id=['zijing',tag,path(c).side,Math.round(c.x*1000),Math.round(c.z*1000)].join('.')
  boxes.push([id,round(c.x),round(c.y),round(c.z),round(c.w),round(c.h),round(c.d),0])
}
for(const c of caps) {
  const mate=posts.filter(p=>Math.abs(p.x-c.x)<.001&&Math.abs(p.z-c.z)<.001&&
    p.w<c.w&&p.d<c.d&&Math.abs(p.y+p.h/2-c.y)<c.h/2)
  assert.equal(mate.length,1,'Missing or ambiguous post')
  push('Balustrade.Post',mate[0]);push('Balustrade.Cap',c)
}
// Test the horizontal crossing at walkway inset .81 m. The lower limit
// of sign components must intersect the upper hemisphere of a capsule
// (.56 half length, .216 radius, centre +.816) lifted over the low rail.
// Only solid pieces of the outer pedestrian sign reach this passage.
for(const tag of ['Sign.Back','Sign.Blue'])for(const c of all(tag)){
  const {dz,low}=path(c)
  const near=Math.max(0,dz-c.d/2-.81,-.36-dz-c.d/2)
  if(Math.hypot(near,Math.max(0,low-(1.082+.091+.816+.56)))<.216)push(tag,c)
}
// Crossbars are already represented in zijing-frame. Count actual
// crossbars for traceability, never stack a second collider on them.
const steel=groups.get('Trellis.Steel')!
const crossbars=steel.components().filter(f=>{
  const p=f.flat().map(i=>steel.points[i])
  const span=(k:number)=>Math.max(...p.map(v=>v[k]))-Math.min(...p.map(v=>v[k]))
  return f.length===12&&span(0)<.1&&span(2)>3
}).length
assert.equal(crossbars,166)
assert.equal(caps.length,208)
assert.equal(new Set(boxes.map(b=>b[0])).size,boxes.length)
boxes.sort((a,b)=>a[1]-b[1]||a[3]-b[3]||a[2]-b[2])
const source={author:'FeiYi-od',project:'KevinYoung-Kw/scau-wushan #51',
  credits:'content/campus/CREDITS.md',terms:'LICENSING.md',asset:'district.zijing.span',packPath,origin,
  modelPath,sha256:digest(model),contactPath,contactSha256:digest(layer),
  alreadyInLayer:{name:'zijing-frame',crossbars}}
// The Huashan parcel shop is assembled from contiguous cuboids sharing
// vertices. A post and its ceiling can be in the same render component.
// Verify all six sides of each individual panel before adding a solid.
const parcelPack=JSON.parse(readFileSync('content/packs/campus.hsroads.json','utf8'))
const shop=parcelPack.entities.find((e:{view?:{asset?:string}})=>e.view?.asset==='hsparcel')
assert(shop&&!shop.rotation&&!shop.yaw&&!shop.scale&&shop.p.every((n:number)=>n===0))
const shopPath='public/'+parcelPack.models.hsparcel
const parcel=readFileSync(shopPath)
const layerBytes=gunzipSync(readFileSync('public/campus/hsreal.bin.gz'))
const signed=JSON.parse(layerBytes.subarray(4,4+layerBytes.readUInt32LE(0)).toString())
assert.equal(signed.models.hsparcel,digest(parcel))
const canopies:Box[]=[]
const parts=new Map<string,Group>()
extract(parcel,shop.p,name=>{
  if(!name.startsWith('huashan-parcel-parcel-'))return
  if(!parts.has(name))parts.set(name,new Group())
  return parts.get(name)
})
for(const [name,group] of parts){
  const fs=group.triangles
  for(let i=0;i+12<=fs.length;i++){
    const b=cuboid(group,fs.slice(i,i+12))
    if(!b||b.h<.17||b.h>.27||Math.min(b.d,b.w)<1.2)continue
    const id='hsparcel.ceiling.'+name+'.'+i
    canopies.push([id,round(b.x),round(b.y),round(b.z),round(b.w),round(b.h),round(b.d),0])
    i+=11
  }
}
assert.equal(canopies.length,4,'Check the ceiling cut after a parcel shop revision')
const roof={author:'Qiongkura',project:'KevinYoung-Kw/scau-wushan #48',
  model:shopPath,sha256:digest(parcel),terms:'LICENSING.md',credits:'content/campus/CREDITS.md'}
// Track fences use a solid masonry envelope for collision. Its top
// includes the posts, 23 cm above the actual horizontal grip. Find each
// upper square steel section by pairing its top face with a second,
// equally long lower rail. Do not create a climbable solid from the bar.
const track=parcelPack.entities.find((e:{view?:{asset?:string}})=>e.view?.asset==='hstrack')
assert(track&&!track.rotation&&!track.yaw&&!track.scale&&track.p.every((n:number)=>n===0))
const trackPath='public/'+parcelPack.models.hstrack,trackModel=readFileSync(trackPath)
assert.equal(signed.models.hstrack,digest(trackModel))
const bars=new Group()
extract(trackModel,track.p,n=>n==='huashan-track.track'?bars:undefined)
const pool=parcelPack.entities.find((e:{view?:{asset?:string}})=>e.view?.asset==='hspool')
assert(pool&&!pool.rotation&&!pool.yaw&&!pool.scale&&pool.p.every((n:number)=>n===0))
const poolPath='public/'+parcelPack.models.hspool,poolModel=readFileSync(poolPath)
assert.equal(signed.models.hspool,digest(poolModel))
extract(poolModel,pool.p,n=>n.startsWith('huashan-pool.921932536')?bars:undefined)
type Bar=[number,number,number,number,number]
const strips:Bar[]=[]
for(let i=0;i+1<bars.triangles.length;i++){
  const f=bars.triangles[i],g=bars.triangles[i+1]
  const ids=[...new Set(f.concat(g))]
  if(ids.length!==4)continue
  const p=ids.map(j=>bars.points[j])
  if(!p.every(q=>q[1]===p[0][1]))continue
  // A point belongs to the short side of exactly one other vertex.
  const distance=(a:V,b:V)=>Math.hypot(a[0]-b[0],a[2]-b[2])
  const [a,b,c,d]=[p[0],...p.slice(1).sort((a,b)=>distance(a,p[0])-distance(b,p[0]))]
  const width=distance(a,b),length=distance(a,c)
  if(width<.045||width>.084||length<2.3||Math.abs(distance(c,d)-width)>.0003||
     Math.abs(distance(b,d)-length)>.0003||Math.abs(distance(a,d)-distance(b,c))>.0003)continue
  const diag=f.filter(j=>g.includes(j)).map(j=>bars.points[j])
  if(diag.length!==2||distance(...diag as [V,V])<=length)continue
  const m=(a:V,b:V)=>[round((a[0]+b[0])/2),round((a[2]+b[2])/2)] as const
  const l=m(a,b),r=m(c,d)
  strips.push(l[0]<r[0]||l[0]===r[0]&&l[1]<r[1]?[...l,...r,round(a[1])]:[...r,...l,round(a[1])])
  i++
}
const rails=strips.filter(r=>{
  const sections=strips.filter(s=>s.slice(0,4).every((v,i)=>Math.abs(v-r[i])<.001))
  return sections.every(s=>s[4]<=r[4])&&sections.some(s=>r[4]-s[4]>.76&&r[4]-s[4]<1.34)
    &&sections.some(s=>r[4]-s[4]>.045&&r[4]-s[4]<.084)
})
assert(rails.length>=3&&rails.some(([a,b,c,d])=>a< -1414&&c> -1414&&Math.abs(b-d)<.01),'Check the Huashan crossbars after a model revision')
const crossrail=[{...roof,model:trackPath,sha256:digest(trackModel)},{...roof,model:poolPath,sha256:digest(poolModel)}]
const {panels,geometry}=overhangs()
const store=storeCeilings()
panels.push(...store.faces)
const pathOut='local/v15/web/clearance.json'
writeFileSync(pathOut,JSON.stringify({source,roof,crossrail,geometry,boxes:boxes.concat(canopies),panels,rails,store:store.source,...venueParts()})+'\n')
console.log(pathOut,boxes.length,'bridge solids,',canopies.length,'canopies,',rails.length,'rails,',panels.length,'overhangs')
